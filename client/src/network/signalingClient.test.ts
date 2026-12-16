import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SignalingClient,
  type WebSocketLike,
  buildRtcConfiguration,
  fetchIceServers,
} from "./signalingClient.js";

class MockWebSocket implements WebSocketLike {
  public readyState = 0;
  public sent: string[] = [];
  public onopen: ((ev: unknown) => void) | null = null;
  public onmessage: ((ev: { data: unknown }) => void) | null = null;
  public onclose: ((ev: { code?: number; reason?: string }) => void) | null = null;
  public onerror: ((ev: unknown) => void) | null = null;

  public send(data: string): void {
    this.sent.push(data);
  }
  public close(code = 1000, reason = ""): void {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
  public triggerOpen(): void {
    this.readyState = 1;
    this.onopen?.({});
  }
  public triggerMessage(data: unknown): void {
    this.onmessage?.({ data });
  }
  public triggerDrop(code = 1006, reason = "dropped"): void {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
}

describe("SignalingClient", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("ignores bad frames, reconnects with backoff, and stops on permanent close codes", () => {
    vi.useFakeTimers();
    const sockets: MockWebSocket[] = [];
    const client = new SignalingClient({
      wsUrl: "ws://localhost:8787/ws",
      webSocketFactory: () => {
        const s = new MockWebSocket();
        sockets.push(s);
        return s;
      },
      baseReconnectMs: 100,
      maxReconnectMs: 1000,
    });

    const receivedTypes: string[] = [];
    client.onMessage((m) => receivedTypes.push(m.type));

    let permanent = false;
    client.onPermanentClose(() => {
      permanent = true;
    });

    client.connect();
    expect(sockets).toHaveLength(1);
    sockets[0]!.triggerOpen();

    // Bad frames ignored safely
    sockets[0]!.triggerMessage("{invalid json");
    sockets[0]!.triggerMessage('{"type":"CREATE_ROOM","hostToken":"x","__proto__":{}}');
    sockets[0]!.triggerMessage(
      JSON.stringify({ type: "HOST_RECONNECTED", roomCode: "ABCDEF" })
    );
    expect(receivedTypes).toEqual(["HOST_RECONNECTED"]);

    // Unexpected drop schedules reconnect
    sockets[0]!.triggerDrop(1006, "net");
    expect(client.getStatus()).toBe("disconnected");
    vi.advanceTimersByTime(300);
    expect(sockets).toHaveLength(2);
    sockets[1]!.triggerOpen();
    expect(client.getStatus()).toBe("connected");

    // Permanent close code 4002 stops reconnecting
    sockets[1]!.triggerDrop(4002, "expired");
    expect(permanent).toBe(true);
    expect(client.getStatus()).toBe("permanently_closed");
    vi.advanceTimersByTime(5000);
    expect(sockets).toHaveLength(2);
  });

  it("fetches ICE servers with STUN fallback and builds relay config", async () => {
    const badFetch = vi.fn(async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;

    const fallback = await fetchIceServers("http://localhost:8787", badFetch);
    expect(fallback.hasTurn).toBe(false);
    expect(fallback.iceServers.length).toBeGreaterThan(0);

    const rtc = buildRtcConfiguration(fallback.iceServers, true);
    expect(rtc.iceTransportPolicy).toBe("relay");
  });
});
