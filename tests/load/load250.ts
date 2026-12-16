import "fake-indexeddb/auto";
import { WebSocket } from "ws";
import {
  type DataChannelMessage,
  type IceCandidatePayload,
  MAX_PLAYERS,
  SCHEMA_VERSION,
  createDefaultModeSettings,
  createDefaultScoringProfile,
  generateSecureToken,
  parseDataChannelMessage,
  parseSignalingMessage,
  serializeBoundedMessage,
  type QuestionBank,
} from "@quiz-platform/shared";
import { createSignalingServer } from "../../signaling-server/server.js";
import { HostGameEngine } from "../../client/src/engine/hostGameEngine.js";
import {
  type DataChannelLike,
  HostPeerManager,
  type PeerConnectionLike,
} from "../../client/src/network/hostPeerManager.js";
import {
  SignalingClient,
  type WebSocketLike,
} from "../../client/src/network/signalingClient.js";
import { QuizDb, uint8ToBase64 } from "../../client/src/storage/quizDb.js";

class SimDataChannel implements DataChannelLike {
  public readyState: RTCDataChannelState = "open";
  public bufferedAmount = 0;
  public bufferedAmountLowThreshold = 0;
  public onopen: ((ev: unknown) => void) | null = null;
  public onclose: ((ev: unknown) => void) | null = null;
  public onerror: ((ev: unknown) => void) | null = null;
  public onmessage: ((ev: { data: unknown }) => void) | null = null;
  public onbufferedamountlow: ((ev: unknown) => void) | null = null;

  public peer: SimDataChannel | null = null;
  public onSentToHost?: (raw: string) => void;

  public send(data: string): void {
    if (this.peer?.onmessage) {
      const target = this.peer;
      queueMicrotask(() => target.onmessage?.({ data }));
    }
    this.onSentToHost?.(data);
  }
  public close(): void {
    this.readyState = "closed";
  }
}

class SimPeerConnection implements PeerConnectionLike {
  public connectionState: RTCPeerConnectionState = "connected";
  public remoteDescription: RTCSessionDescriptionInit | null = null;
  public onicecandidate:
    | ((ev: { candidate: RTCIceCandidate | IceCandidatePayload | null }) => void)
    | null = null;
  public onconnectionstatechange: ((ev: unknown) => void) | null = null;
  public ondatachannel: ((ev: { channel: DataChannelLike }) => void) | null = null;
  public hostChannel = new SimDataChannel();
  public playerChannel = new SimDataChannel();

  public constructor() {
    this.hostChannel.peer = this.playerChannel;
    this.playerChannel.peer = this.hostChannel;
  }

  public createDataChannel(): DataChannelLike {
    return this.hostChannel;
  }
  public async createOffer(): Promise<RTCSessionDescriptionInit> {
    return { type: "offer", sdp: "v=0 sim-offer" };
  }
  public async createAnswer(): Promise<RTCSessionDescriptionInit> {
    return { type: "answer", sdp: "v=0 sim-answer" };
  }
  public async setLocalDescription(): Promise<void> {}
  public async setRemoteDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    this.remoteDescription = desc;
  }
  public async addIceCandidate(): Promise<void> {}
  public close(): void {
    this.connectionState = "closed";
  }
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx] ?? 0;
}

async function runLoadTest(): Promise<void> {
  const cpuStart = process.cpuUsage();
  const tStart = performance.now();

  const srv = createSignalingServer({ corsOrigins: ["http://localhost:5173"] });
  const port = await srv.listen(0);
  const wsUrl = `ws://127.0.0.1:${port}/ws`;
  const httpUrl = `http://127.0.0.1:${port}`;

  const db = new QuizDb(`load-test-${Date.now()}`);

  // Create a ~120 KB valid PNG asset in IndexedDB
  const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const rawImg = new Uint8Array(120 * 1024);
  rawImg.set(pngHeader, 0);
  const assetId = "load-img-1";
  await db.saveAsset({
    assetId,
    mimeType: "image/png",
    dataBase64: uint8ToBase64(rawImg),
    width: 800,
    height: 600,
    byteLength: rawImg.byteLength,
    createdAtMs: Date.now(),
  });

  const bank: QuestionBank = {
    id: "load-bank",
    schemaVersion: SCHEMA_VERSION,
    title: "250-Player Load Quiz",
    createdAtMs: Date.now(),
    updatedAtMs: Date.now(),
    questions: [
      {
        id: "q1",
        type: "IMAGE_BASED",
        prompt: "Load test question with 120KB PNG image",
        image: { assetId },
        options: [
          { id: "o1", text: "Alpha" },
          { id: "o2", text: "Beta" },
        ],
        correctOptionId: "o1",
      },
    ],
  };

  const hostToken = generateSecureToken();
  const hostSignaling = new SignalingClient({
    wsUrl,
    httpUrl,
    webSocketFactory: (url) =>
      new WebSocket(url, {
        headers: { Origin: "http://localhost:5173", "x-forwarded-for": "10.99.0.1" },
      }) as unknown as WebSocketLike,
  });

  const roomCode = await new Promise<string>((resolve, reject) => {
    hostSignaling.onMessage((msg) => {
      if (msg.type === "ROOM_CREATED") resolve(msg.roomCode);
      if (msg.type === "ROOM_ERROR") reject(new Error(`${msg.code}: ${msg.message}`));
    });
    hostSignaling.onOpen(() => {
      hostSignaling.send({ type: "CREATE_ROOM", hostToken });
    });
    hostSignaling.connect();
  });

  const pcs: SimPeerConnection[] = [];
  const hostPeerManager = new HostPeerManager({
    signaling: hostSignaling,
    roomCode,
    peerConnectionFactory: () => {
      const pc = new SimPeerConnection();
      pcs.push(pc);
      return pc;
    },
  });

  const mode = createDefaultModeSettings();
  mode.introMs = 100;
  mode.timeLimitSec = 30;
  mode.options = { allowEarlyEnd: true };

  const engine = new HostGameEngine({
    db,
    transport: hostPeerManager,
    bank,
    scoringProfile: createDefaultScoringProfile(),
    modeSettings: mode,
    roomCode,
    hostToken,
  });

  const playerSockets: WebSocket[] = [];
  const joinLatencies: number[] = [];
  const ackLatencies: number[] = [];
  const ackedPlayers = new Set<string>();
  const assetChunksSeen = new Map<string, Set<number>>();
  const playerIdByTarget = new Map<string, SimPeerConnection>();
  let pcCursor = 0;

  // Connect 250 simulated players over real WebSockets in batches of 25 (within Windows TCP backlog)
  for (let batchStart = 0; batchStart < MAX_PLAYERS; batchStart += 25) {
    const batchCount = Math.min(25, MAX_PLAYERS - batchStart);
    await Promise.all(
      Array.from({ length: batchCount }, async (_, offset) => {
        const idx = batchStart + offset;
        const i = idx + 1;
        const playerId = `load_p_${i}`;
        const resumeToken = generateSecureToken();
        const nickname = `Bot${i}`;
        const fakeIp = `10.${Math.floor(i / 64)}.${i % 64}.1`;
        const joinStart = performance.now();

        await new Promise<void>((resolve, reject) => {
          const ws = new WebSocket(wsUrl, {
            headers: { Origin: "http://localhost:5173", "x-forwarded-for": fakeIp },
          });
          playerSockets.push(ws);

          ws.on("open", () => {
            ws.send(
              serializeBoundedMessage({
                type: "JOIN_ROOM",
                roomCode,
                playerId,
                resumeToken,
                nickname,
              })
            );
          });

          ws.on("message", (buf) => {
            const msg = parseSignalingMessage(buf.toString("utf8"));
            if (!msg) return;
            if (msg.type === "JOIN_ACCEPTED") {
              joinLatencies.push(performance.now() - joinStart);
            } else if (msg.type === "SDP_OFFER") {
              const pc = pcs[pcCursor++];
              if (!pc) {
                reject(new Error("Missing SimPeerConnection for offer"));
                return;
              }
              playerIdByTarget.set(playerId, pc);

              let submitSentAt = 0;
              pc.playerChannel.onmessage = (ev) => {
                if (typeof ev.data !== "string") return;
                const dcMsg: DataChannelMessage | null = parseDataChannelMessage(ev.data);
                if (!dcMsg) return;
                if (dcMsg.type === "ASSET_CHUNK") {
                  let seen = assetChunksSeen.get(playerId);
                  if (!seen) {
                    seen = new Set();
                    assetChunksSeen.set(playerId, seen);
                  }
                  seen.add(dcMsg.index);
                  if (seen.size === dcMsg.total) {
                    pc.playerChannel.send(
                      serializeBoundedMessage({ type: "ASSET_READY", assetId: dcMsg.assetId })
                    );
                  }
                } else if (dcMsg.type === "QUESTION_START") {
                  submitSentAt = performance.now();
                  pc.playerChannel.send(
                    serializeBoundedMessage({
                      type: "SUBMIT_ANSWER",
                      questionId: dcMsg.publicQuestion.id,
                      payload: { kind: "IMAGE_BASED", optionId: i % 2 === 0 ? "o1" : "o2" },
                      clientSentAtMs: Date.now(),
                    })
                  );
                } else if (dcMsg.type === "ANSWER_ACK" && dcMsg.accepted) {
                  ackLatencies.push(performance.now() - submitSentAt);
                  ackedPlayers.add(playerId);
                }
              };

              ws.send(
                serializeBoundedMessage({
                  type: "SDP_ANSWER",
                  roomCode,
                  playerId,
                  sdp: "v=0 sim-answer",
                })
              );
              pc.hostChannel.onopen?.({});
              resolve();
            } else if (msg.type === "ROOM_ERROR") {
              reject(new Error(`${msg.code}: ${msg.message}`));
            }
          });

          ws.on("error", reject);
        });
      })
    );
  }

  // Start quiz and wait until engine finishes question + reaches QUESTION_REVEAL
  await engine.startGame();

  const deadlineWait = Date.now() + 20_000;
  while (engine.getStateView().phase !== "QUESTION_REVEAL" && Date.now() < deadlineWait) {
    await new Promise((r) => setTimeout(r, 50));
  }

  if (engine.getStateView().phase !== "QUESTION_REVEAL") {
    throw new Error(`Expected QUESTION_REVEAL, stuck in ${engine.getStateView().phase}`);
  }

  await engine.showLeaderboard();
  await engine.nextQuestion();

  const state = engine.getStateView();
  const report = state.lastReport;
  if (!report || report.contestants.length !== MAX_PLAYERS) {
    throw new Error(`Expected ${MAX_PLAYERS} contestants in report, got ${report?.contestants.length}`);
  }
  if (ackedPlayers.size !== MAX_PLAYERS) {
    throw new Error(`Expected ${MAX_PLAYERS} acknowledged answers, got ${ackedPlayers.size}`);
  }

  const totalDurationMs = performance.now() - tStart;
  const cpuUsed = process.cpuUsage(cpuStart);
  const mem = process.memoryUsage();

  joinLatencies.sort((a, b) => a - b);
  ackLatencies.sort((a, b) => a - b);

  console.log("=== 250-Player Load Test Summary ===");
  console.log(`Players connected & answered: ${ackedPlayers.size} / ${MAX_PLAYERS} (0 lost ACKs)`);
  console.log(`Image asset chunks delivered: 120 KB PNG to ${assetChunksSeen.size} players`);
  console.log(
    `Join signaling latency (ms): p50=${percentile(joinLatencies, 50).toFixed(1)}, p95=${percentile(joinLatencies, 95).toFixed(1)}, max=${(joinLatencies[joinLatencies.length - 1] ?? 0).toFixed(1)}`
  );
  console.log(
    `Answer -> ACK latency (ms): p50=${percentile(ackLatencies, 50).toFixed(1)}, p95=${percentile(ackLatencies, 95).toFixed(1)}, max=${(ackLatencies[ackLatencies.length - 1] ?? 0).toFixed(1)}`
  );
  console.log(`Total elapsed: ${(totalDurationMs / 1000).toFixed(2)}s`);
  console.log(
    `Memory: rss=${(mem.rss / (1024 * 1024)).toFixed(1)} MB, heapUsed=${(mem.heapUsed / (1024 * 1024)).toFixed(1)} MB`
  );
  console.log(
    `CPU time: user=${(cpuUsed.user / 1000).toFixed(1)} ms, system=${(cpuUsed.system / 1000).toFixed(1)} ms`
  );
  console.log(
    "Note: Signaling WebSockets, HostPeerManager queuing/batching, HostGameEngine, and IndexedDB ran live; RTCPeerConnection transport used in-memory simulated DataChannels (live 250-browser WebRTC capacity remains unverified outside simulation)."
  );

  for (const ws of playerSockets) {
    ws.close();
  }
  engine.dispose();
  hostPeerManager.dispose();
  hostSignaling.close();
  await db.close();
  await srv.close();
}

void runLoadTest().catch((err) => {
  console.error("Load test failed:", err);
  process.exit(1);
});
