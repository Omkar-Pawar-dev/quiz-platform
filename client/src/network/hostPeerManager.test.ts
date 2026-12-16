import { describe, expect, it } from "vitest";
import {
  BUFFERED_AMOUNT_PAUSE_BYTES,
  type IceCandidatePayload,
  MAX_PENDING_SETUPS,
  generateSecureToken,
  serializeBoundedMessage,
} from "@quiz-platform/shared";
import {
  type DataChannelLike,
  HostPeerManager,
  type PeerConnectionLike,
} from "./hostPeerManager.js";
import { SignalingClient, type WebSocketLike } from "./signalingClient.js";

class MockWs implements WebSocketLike {
  public readyState = 1;
  public sent: string[] = [];
  public onopen: ((ev: unknown) => void) | null = null;
  public onmessage: ((ev: { data: unknown }) => void) | null = null;
  public onclose: ((ev: { code?: number; reason?: string }) => void) | null = null;
  public onerror: ((ev: unknown) => void) | null = null;
  public send(data: string): void {
    this.sent.push(data);
  }
  public close(): void {
    this.readyState = 3;
  }
}

class MockDataChannel implements DataChannelLike {
  public readyState: RTCDataChannelState = "connecting";
  public bufferedAmount = 0;
  public bufferedAmountLowThreshold = 0;
  public sent: string[] = [];
  public onopen: ((ev: unknown) => void) | null = null;
  public onclose: ((ev: unknown) => void) | null = null;
  public onerror: ((ev: unknown) => void) | null = null;
  public onmessage: ((ev: { data: unknown }) => void) | null = null;
  public onbufferedamountlow: ((ev: unknown) => void) | null = null;

  public send(data: string): void {
    this.sent.push(data);
  }
  public close(): void {
    this.readyState = "closed";
  }
  public open(): void {
    this.readyState = "open";
    this.onopen?.({});
  }
}

class MockPeerConnection implements PeerConnectionLike {
  public connectionState: RTCPeerConnectionState = "new";
  public remoteDescription: RTCSessionDescriptionInit | null = null;
  public onicecandidate:
    | ((ev: { candidate: RTCIceCandidate | IceCandidatePayload | null }) => void)
    | null = null;
  public onconnectionstatechange: ((ev: unknown) => void) | null = null;
  public ondatachannel: ((ev: { channel: DataChannelLike }) => void) | null = null;
  public channel = new MockDataChannel();

  public createDataChannel(): DataChannelLike {
    return this.channel;
  }
  public async createOffer(): Promise<RTCSessionDescriptionInit> {
    return { type: "offer", sdp: "v=0 mock-offer" };
  }
  public async createAnswer(): Promise<RTCSessionDescriptionInit> {
    return { type: "answer", sdp: "v=0 mock-answer" };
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

function createStubSignaling(): SignalingClient {
  const ws = new MockWs();
  const client = new SignalingClient({
    webSocketFactory: () => ws,
    fetchFn: (async () => ({
      ok: true,
      json: async () => ({
        iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
        hasTurn: false,
        ttlSec: 60,
      }),
    })) as unknown as typeof fetch,
  });
  client.connect();
  ws.onopen?.({});
  return client;
}

describe("HostPeerManager", () => {
  it("caps pending setups at MAX_PENDING_SETUPS=10 and drains queue as peers open", async () => {
    const signaling = createStubSignaling();
    const pcs: MockPeerConnection[] = [];
    const manager = new HostPeerManager({
      signaling,
      roomCode: "ABCDEF",
      peerConnectionFactory: () => {
        const pc = new MockPeerConnection();
        pcs.push(pc);
        return pc;
      },
    });

    for (let i = 1; i <= 15; i++) {
      await manager.handleSignalingMessage({
        type: "PEER_JOINED",
        roomCode: "ABCDEF",
        playerId: `p${i}`,
        resumeToken: generateSecureToken(),
        nickname: `Player${i}`,
      });
    }
    await new Promise((r) => setTimeout(r, 10));

    expect(manager.getPendingSetupCount()).toBe(MAX_PENDING_SETUPS);
    expect(manager.getQueuedSetupCount()).toBe(5);
    expect(pcs).toHaveLength(10);

    // Open first 5 channels -> queue drains completely
    for (let i = 0; i < 5; i++) {
      pcs[i]!.channel.open();
    }
    await new Promise((r) => setTimeout(r, 10));
    expect(pcs).toHaveLength(15);
    expect(manager.getQueuedSetupCount()).toBe(0);

    manager.dispose();
  });

  it("pauses slow peers via bufferedAmount without blocking fast peers and rejects bad tokens", async () => {
    const signaling = createStubSignaling();
    const pcs: MockPeerConnection[] = [];
    const manager = new HostPeerManager({
      signaling,
      roomCode: "ABCDEF",
      peerConnectionFactory: () => {
        const pc = new MockPeerConnection();
        pcs.push(pc);
        return pc;
      },
    });

    const p1Tok = generateSecureToken();
    await manager.handleSignalingMessage({
      type: "PEER_JOINED",
      roomCode: "ABCDEF",
      playerId: "slow",
      resumeToken: p1Tok,
      nickname: "Slow",
    });
    await manager.handleSignalingMessage({
      type: "PEER_JOINED",
      roomCode: "ABCDEF",
      playerId: "fast",
      resumeToken: generateSecureToken(),
      nickname: "Fast",
    });

    // Reject same playerId with mismatched resumeToken
    await manager.handleSignalingMessage({
      type: "PEER_JOINED",
      roomCode: "ABCDEF",
      playerId: "slow",
      resumeToken: generateSecureToken(),
      nickname: "Imposter",
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(pcs).toHaveLength(2);

    pcs[0]!.channel.open();
    pcs[1]!.channel.open();

    // Slow peer buffer exceeds 1 MB
    pcs[0]!.channel.bufferedAmount = BUFFERED_AMOUNT_PAUSE_BYTES + 1;

    await manager.broadcastBatched(["slow", "fast"], () => ({
      type: "PING",
      clientSentAtMs: 1234,
    }));

    expect(pcs[0]!.channel.sent).toHaveLength(0);
    expect(pcs[1]!.channel.sent).toHaveLength(1);

    // Draining buffer flushes queued message to slow peer
    pcs[0]!.channel.bufferedAmount = 0;
    pcs[0]!.channel.onbufferedamountlow?.({});
    expect(pcs[0]!.channel.sent).toHaveLength(1);

    // Incoming message uses authenticated channel playerId, ignoring spoofed fields
    const received: Array<{ pid: string; type: string }> = [];
    manager.onDataMessage((pid, m) => received.push({ pid, type: m.type }));
    pcs[1]!.channel.onmessage?.({
      data: serializeBoundedMessage({ type: "PLAYER_HELLO", clientSentAtMs: 50 }),
    });
    expect(received).toEqual([{ pid: "fast", type: "PLAYER_HELLO" }]);

    manager.dispose();
  });
});
