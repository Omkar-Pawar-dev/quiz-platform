import "fake-indexeddb/auto";
import { WebSocket } from "ws";
import {
  type DataChannelMessage,
  type IceCandidatePayload,
  MAX_MESSAGE_BYTES,
  MAX_PLAYERS,
  SCHEMA_VERSION,
  createDefaultModeSettings,
  createDefaultRaceModeSettings,
  createDefaultScoringProfile,
  generateSecureToken,
  parseDataChannelMessage,
  parseSignalingMessage,
  serializeBoundedMessage,
  utf8ByteLength,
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

interface ConnectedSimPlayer {
  playerId: string;
  pc: SimPeerConnection;
  ws: WebSocket;
  index: number;
}

async function connectSimPlayers(params: {
  count: number;
  roomCode: string;
  wsUrl: string;
  pcs: SimPeerConnection[];
}): Promise<{ players: ConnectedSimPlayer[]; joinLatencies: number[] }> {
  const { count, roomCode, wsUrl, pcs } = params;
  const players: ConnectedSimPlayer[] = [];
  const joinLatencies: number[] = [];
  let pcCursor = 0;

  // Connect in batches of 25 to stay within Windows TCP backlog
  for (let batchStart = 0; batchStart < count; batchStart += 25) {
    const batchCount = Math.min(25, count - batchStart);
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
              players.push({ playerId, pc, ws, index: i });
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

  return { players, joinLatencies };
}

async function runClassicLoadTest(playerCount: number): Promise<void> {
  const cpuStart = process.cpuUsage();
  const tStart = performance.now();

  const srv = createSignalingServer({ corsOrigins: ["http://localhost:5173"] });
  const port = await srv.listen(0);
  const wsUrl = `ws://127.0.0.1:${port}/ws`;
  const httpUrl = `http://127.0.0.1:${port}`;
  const db = new QuizDb(`load-classic-${Date.now()}`);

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
    id: "load-bank-classic",
    schemaVersion: SCHEMA_VERSION,
    title: `${playerCount}-Player Classic Load Quiz`,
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
    hostSignaling.onOpen(() => hostSignaling.send({ type: "CREATE_ROOM", hostToken }));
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

  const { players, joinLatencies } = await connectSimPlayers({
    count: playerCount,
    roomCode,
    wsUrl,
    pcs,
  });

  const ackLatencies: number[] = [];
  const ackedPlayers = new Set<string>();
  const assetChunksSeen = new Map<string, Set<number>>();

  for (const { playerId, pc, index } of players) {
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
            payload: { kind: "IMAGE_BASED", optionId: index % 2 === 0 ? "o1" : "o2" },
            clientSentAtMs: Date.now(),
          })
        );
      } else if (dcMsg.type === "ANSWER_ACK" && dcMsg.accepted) {
        ackLatencies.push(performance.now() - submitSentAt);
        ackedPlayers.add(playerId);
      }
    };
  }

  await engine.startGame();

  const deadlineWait = Date.now() + 25_000;
  while (engine.getStateView().phase !== "QUESTION_REVEAL" && Date.now() < deadlineWait) {
    await new Promise((r) => setTimeout(r, 50));
  }
  if (engine.getStateView().phase !== "QUESTION_REVEAL") {
    throw new Error(`Classic stuck in ${engine.getStateView().phase}`);
  }

  await engine.showLeaderboard();
  await engine.nextQuestion();

  const report = engine.getStateView().lastReport;
  if (!report || report.contestants.length !== playerCount) {
    throw new Error(`Expected ${playerCount} contestants in Classic report, got ${report?.contestants.length}`);
  }
  if (ackedPlayers.size !== playerCount) {
    throw new Error(`Expected ${playerCount} ACKs in Classic, got ${ackedPlayers.size}`);
  }

  const totalDurationMs = performance.now() - tStart;
  const cpuUsed = process.cpuUsage(cpuStart);
  const mem = process.memoryUsage();
  joinLatencies.sort((a, b) => a - b);
  ackLatencies.sort((a, b) => a - b);

  console.log(`\n=== [Classic] ${playerCount}-Player Load Test Summary ===`);
  console.log(`Players connected & answered: ${ackedPlayers.size} / ${playerCount} (0 lost ACKs)`);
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

  for (const p of players) p.ws.close();
  engine.dispose();
  hostPeerManager.dispose();
  hostSignaling.close();
  await db.close();
  await srv.close();
}

async function runRaceAndTeamsLoadTest(playerCount: number): Promise<void> {
  const tStart = performance.now();
  const srv = createSignalingServer({ corsOrigins: ["http://localhost:5173"] });
  const port = await srv.listen(0);
  const wsUrl = `ws://127.0.0.1:${port}/ws`;
  const httpUrl = `http://127.0.0.1:${port}`;
  const db = new QuizDb(`load-race-teams-${Date.now()}`);

  // Spy on saveSnapshot to verify Race debouncing prevents O(N*Q) snapshot storms
  let snapshotWrites = 0;
  const origSaveSnapshot = db.saveSnapshot.bind(db);
  db.saveSnapshot = async (snapshot) => {
    snapshotWrites += 1;
    return origSaveSnapshot(snapshot);
  };

  const bank: QuestionBank = {
    id: "load-bank-race",
    schemaVersion: SCHEMA_VERSION,
    title: `${playerCount}-Player Race + Teams Load Quiz`,
    createdAtMs: Date.now(),
    updatedAtMs: Date.now(),
    questions: [1, 2, 3].map((qNum) => ({
      id: `rq${qNum}`,
      type: "TRUE_FALSE" as const,
      prompt: `Race Q${qNum}: 2 + 2 = 4?`,
      trueLabel: "True",
      falseLabel: "False",
      correctValue: true,
    })),
  };

  const hostToken = generateSecureToken();
  const hostSignaling = new SignalingClient({
    wsUrl,
    httpUrl,
    webSocketFactory: (url) =>
      new WebSocket(url, {
        headers: { Origin: "http://localhost:5173", "x-forwarded-for": "10.98.0.1" },
      }) as unknown as WebSocketLike,
  });

  const roomCode = await new Promise<string>((resolve, reject) => {
    hostSignaling.onMessage((msg) => {
      if (msg.type === "ROOM_CREATED") resolve(msg.roomCode);
      if (msg.type === "ROOM_ERROR") reject(new Error(`${msg.code}: ${msg.message}`));
    });
    hostSignaling.onOpen(() => hostSignaling.send({ type: "CREATE_ROOM", hostToken }));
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

  const raceModeSettings = createDefaultRaceModeSettings("load-race-mode");
  raceModeSettings.timeLimitSec = 120;
  raceModeSettings.options.totalTimeLimitSec = 120;

  const engine = new HostGameEngine({
    db,
    transport: hostPeerManager,
    bank,
    scoringProfile: createDefaultScoringProfile(),
    modeSettings: raceModeSettings,
    roomCode,
    hostToken,
    teamConfig: { enabled: true, maxTeamSize: 4, allowSolo: true },
  });

  const { players } = await connectSimPlayers({
    count: playerCount,
    roomCode,
    wsUrl,
    pcs,
  });

  let maxTeamSyncBytes = 0;
  let teamSyncCount = 0;
  const finishedPlayers = new Set<string>();
  const ackLatencies: number[] = [];

  for (const { playerId, pc, index } of players) {
    let submitSentAt = 0;
    pc.playerChannel.onmessage = (ev) => {
      if (typeof ev.data !== "string") return;
      const byteLen = utf8ByteLength(ev.data);
      const dcMsg = parseDataChannelMessage(ev.data);
      if (!dcMsg) return;
      if (dcMsg.type === "TEAM_SYNC") {
        teamSyncCount += 1;
        if (byteLen > maxTeamSyncBytes) maxTeamSyncBytes = byteLen;
      } else if (dcMsg.type === "QUESTION_START") {
        submitSentAt = performance.now();
        pc.playerChannel.send(
          serializeBoundedMessage({
            type: "SUBMIT_ANSWER",
            questionId: dcMsg.publicQuestion.id,
            payload: { kind: "TRUE_FALSE", value: true },
            clientSentAtMs: Date.now(),
          })
        );
      } else if (dcMsg.type === "ANSWER_ACK" && dcMsg.accepted) {
        ackLatencies.push(performance.now() - submitSentAt);
        if (dcMsg.raceFinished) {
          finishedPlayers.add(playerId);
        } else if (dcMsg.nextPublicQuestion) {
          submitSentAt = performance.now();
          pc.playerChannel.send(
            serializeBoundedMessage({
              type: "SUBMIT_ANSWER",
              questionId: dcMsg.nextPublicQuestion.id,
              payload: { kind: "TRUE_FALSE", value: index % 2 === 0 },
              clientSentAtMs: Date.now(),
            })
          );
        }
      }
    };
  }

  // Stress Teams lobby: every player creates their own unique team simultaneously (up to MAX_PLAYERS teams)
  await Promise.all(
    players.map(({ pc, index }) =>
      Promise.resolve().then(() => {
        pc.playerChannel.send(
          serializeBoundedMessage({ type: "CREATE_TEAM", name: `T${index}` })
        );
      })
    )
  );
  // Wait for 200ms debounced TEAM_SYNC flush
  await new Promise((r) => setTimeout(r, 400));

  if (engine.getStateView().teams.length !== playerCount) {
    throw new Error(
      `Expected ${playerCount} teams created, got ${engine.getStateView().teams.length}`
    );
  }
  if (maxTeamSyncBytes > MAX_MESSAGE_BYTES) {
    throw new Error(
      `TEAM_SYNC exceeded MAX_MESSAGE_BYTES (${maxTeamSyncBytes} > ${MAX_MESSAGE_BYTES})`
    );
  }

  // Reset snapshot counter before starting the Race so we measure in-race snapshot writes only
  snapshotWrites = 0;
  await engine.startGame();

  const deadlineWait = Date.now() + 30_000;
  while (engine.getStateView().phase !== "PODIUM" && Date.now() < deadlineWait) {
    await new Promise((r) => setTimeout(r, 50));
  }
  if (engine.getStateView().phase !== "PODIUM") {
    throw new Error(`Race stuck in ${engine.getStateView().phase} (finished=${finishedPlayers.size})`);
  }

  const report = engine.getStateView().lastReport;
  if (!report || report.contestants.length !== playerCount) {
    throw new Error(`Expected ${playerCount} contestants in Race report, got ${report?.contestants.length}`);
  }
  if (report.teams?.length !== playerCount) {
    throw new Error(`Expected ${playerCount} teams in Race report, got ${report.teams?.length}`);
  }

  const totalAnswers = playerCount * bank.questions.length;
  const totalDurationMs = performance.now() - tStart;
  const mem = process.memoryUsage();
  ackLatencies.sort((a, b) => a - b);

  console.log(`\n=== [Race + Teams] ${playerCount}-Player Load Test Summary ===`);
  console.log(`Teams created: ${engine.getStateView().teams.length} / ${playerCount}`);
  console.log(
    `Slim TEAM_SYNC: max payload=${maxTeamSyncBytes} B (limit ${MAX_MESSAGE_BYTES} B), delivered=${teamSyncCount} frames`
  );
  console.log(`Race players finished: ${finishedPlayers.size} / ${playerCount} (${totalAnswers} total answers)`);
  console.log(`In-race snapshot writes: ${snapshotWrites} (vs ${totalAnswers} unthrottled)`);
  console.log(
    `Answer -> ACK latency (ms): p50=${percentile(ackLatencies, 50).toFixed(1)}, p95=${percentile(ackLatencies, 95).toFixed(1)}, max=${(ackLatencies[ackLatencies.length - 1] ?? 0).toFixed(1)}`
  );
  console.log(`Total elapsed: ${(totalDurationMs / 1000).toFixed(2)}s`);
  console.log(
    `Memory: rss=${(mem.rss / (1024 * 1024)).toFixed(1)} MB, heapUsed=${(mem.heapUsed / (1024 * 1024)).toFixed(1)} MB`
  );

  for (const p of players) p.ws.close();
  engine.dispose();
  hostPeerManager.dispose();
  hostSignaling.close();
  await db.close();
  await srv.close();
}

async function runLoadTest(): Promise<void> {
  const requested = Number(process.env.LOAD_PLAYERS || MAX_PLAYERS);
  const playerCount = Number.isFinite(requested) && requested > 0 ? requested : MAX_PLAYERS;
  const mode = (process.env.LOAD_MODE || "all").toLowerCase();

  if (mode === "all" || mode === "classic") {
    await runClassicLoadTest(playerCount);
  }
  if (mode === "all" || mode === "race" || mode === "teams") {
    await runRaceAndTeamsLoadTest(playerCount);
  }
  console.log(
    "\nNote: Signaling WebSockets, HostPeerManager queuing/batching, HostGameEngine, and IndexedDB ran live; RTCPeerConnection transport used in-memory simulated DataChannels (live multi-browser WebRTC capacity requires real Edge/phone testing)."
  );
}

void runLoadTest().catch((err) => {
  console.error("Load test failed:", err);
  process.exit(1);
});
