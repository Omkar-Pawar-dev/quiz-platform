import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type IceCandidatePayload,
  generateSecureToken,
  parseSignalingMessage,
  serializeBoundedMessage,
} from "@quiz-platform/shared";
import type { DataChannelLike, PeerConnectionLike } from "./hostPeerManager.js";
import { PlayerPeerClient } from "./playerPeerClient.js";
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

class MockPlayerDc implements DataChannelLike {
  public readyState: RTCDataChannelState = "open";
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
}

class MockPlayerPc implements PeerConnectionLike {
  public connectionState: RTCPeerConnectionState = "new";
  public remoteDescription: RTCSessionDescriptionInit | null = null;
  public queuedIceReceived: Array<RTCIceCandidateInit | null> = [];
  public onicecandidate:
    | ((ev: { candidate: RTCIceCandidate | IceCandidatePayload | null }) => void)
    | null = null;
  public onconnectionstatechange: ((ev: unknown) => void) | null = null;
  public ondatachannel: ((ev: { channel: DataChannelLike }) => void) | null = null;

  public createDataChannel(): DataChannelLike {
    return new MockPlayerDc();
  }
  public async createOffer(): Promise<RTCSessionDescriptionInit> {
    return { type: "offer", sdp: "v=0" };
  }
  public async createAnswer(): Promise<RTCSessionDescriptionInit> {
    return { type: "answer", sdp: "v=0 player-answer" };
  }
  public async setLocalDescription(): Promise<void> {}
  public async setRemoteDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    this.remoteDescription = desc;
  }
  public async addIceCandidate(c: RTCIceCandidateInit | null): Promise<void> {
    this.queuedIceReceived.push(c);
  }
  public close(): void {
    this.connectionState = "closed";
  }
}

describe("PlayerPeerClient", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("queues ICE before offer, sends PLAYER_HELLO, syncs clock on PONG, and reconnects", async () => {
    vi.useFakeTimers();
    let now = 1000;
    const ws = new MockWs();
    const signaling = new SignalingClient({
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
    signaling.connect();
    ws.onopen?.({});

    const pcs: MockPlayerPc[] = [];
    const client = new PlayerPeerClient({
      signaling,
      roomCode: "ABCDEF",
      playerId: "p1",
      resumeToken: generateSecureToken(),
      nickname: "Alice",
      nowFn: () => now,
      peerConnectionFactory: () => {
        const pc = new MockPlayerPc();
        pcs.push(pc);
        return pc;
      },
    });

    client.start();
    expect(parseSignalingMessage(ws.sent[0] ?? "")?.type).toBe("JOIN_ROOM");

    // Host ICE arrives before SDP_OFFER -> buffered
    await client.handleSignalingMessage({
      type: "ICE_CANDIDATE",
      roomCode: "ABCDEF",
      senderRole: "host",
      playerId: "p1",
      candidate: { candidate: "candidate:1", sdpMid: "0", sdpMLineIndex: 0 },
    });

    await client.handleSignalingMessage({
      type: "SDP_OFFER",
      roomCode: "ABCDEF",
      targetPlayerId: "p1",
      sdp: "v=0 host-offer",
    });

    expect(pcs).toHaveLength(1);
    expect(pcs[0]!.queuedIceReceived).toHaveLength(1);
    expect(parseSignalingMessage(ws.sent[1] ?? "")?.type).toBe("SDP_ANSWER");

    // DataChannel opens -> PLAYER_HELLO sent
    const dc = new MockPlayerDc();
    pcs[0]!.ondatachannel?.({ channel: dc });
    expect(client.getStatus()).toBe("connected");
    expect(dc.sent[0]).toContain("PLAYER_HELLO");

    // PONG updates clock offset (client 1000->1100, host 1550 => +500ms)
    now = 1100;
    dc.onmessage?.({
      data: serializeBoundedMessage({
        type: "PONG",
        clientSentAtMs: 1000,
        hostNowMs: 1550,
      }),
    });
    expect(client.getClockOffsetMs()).toBe(500);
    expect(client.getHostNowEstimateMs()).toBe(1600);

    // Channel drop triggers JOIN_ROOM rejoin
    dc.onclose?.({});
    expect(client.getStatus()).toBe("reconnecting");
    vi.advanceTimersByTime(1100);
    expect(ws.sent.length).toBeGreaterThanOrEqual(3);
    expect(parseSignalingMessage(ws.sent[ws.sent.length - 1] ?? "")?.type).toBe("JOIN_ROOM");

    client.dispose();
  });
});
