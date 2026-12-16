import {
  type IceServerConfig,
  type IceServersResponse,
  type SignalingMessage,
  isPlainObject,
  parseSignalingMessage,
  serializeBoundedMessage,
} from "@quiz-platform/shared";

export type SignalingStatus = "disconnected" | "connecting" | "connected" | "permanently_closed";

export interface WebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code?: number; reason?: string }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
}

export interface SignalingClientOptions {
  wsUrl?: string;
  httpUrl?: string;
  webSocketFactory?: (url: string) => WebSocketLike;
  fetchFn?: typeof fetch;
  baseReconnectMs?: number;
  maxReconnectMs?: number;
  permanentCloseCodes?: number[];
}

const DEFAULT_STUN: IceServerConfig[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
];

export function getDefaultSignalingUrls(): { httpUrl: string; wsUrl: string } {
  const httpUrl = (
    import.meta.env?.VITE_SIGNALING_HTTP_URL || "http://localhost:8787"
  ).replace(/\/+$/, "");
  const wsUrl =
    import.meta.env?.VITE_SIGNALING_WS_URL || "ws://localhost:8787/ws";
  return { httpUrl, wsUrl };
}

export async function fetchIceServers(
  httpBaseUrl?: string,
  fetchFn: typeof fetch = fetch
): Promise<IceServersResponse> {
  const base = (httpBaseUrl ?? getDefaultSignalingUrls().httpUrl).replace(/\/+$/, "");
  try {
    const res = await fetchFn(`${base}/api/ice-servers`, { method: "GET" });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data: unknown = await res.json();
    if (!isPlainObject(data) || !Array.isArray(data.iceServers)) {
      throw new Error("Malformed ICE response");
    }
    const valid: IceServerConfig[] = [];
    for (const item of data.iceServers) {
      if (!isPlainObject(item)) continue;
      const validUrls =
        typeof item.urls === "string" ||
        (Array.isArray(item.urls) && item.urls.every((u) => typeof u === "string"));
      if (!validUrls) continue;
      valid.push({
        urls: item.urls as string | string[],
        ...(typeof item.username === "string" ? { username: item.username } : {}),
        ...(typeof item.credential === "string" ? { credential: item.credential } : {}),
      });
    }
    if (valid.length === 0) {
      throw new Error("Empty ICE servers");
    }
    return {
      iceServers: valid,
      hasTurn: Boolean(data.hasTurn),
      ttlSec: typeof data.ttlSec === "number" ? data.ttlSec : 60,
    };
  } catch {
    return {
      iceServers: DEFAULT_STUN.map((s) => ({ ...s })),
      hasTurn: false,
      ttlSec: 30,
    };
  }
}

export function buildRtcConfiguration(
  iceServers: IceServerConfig[],
  forceRelay = false
): RTCConfiguration {
  return {
    iceServers: iceServers.map((s) => ({ ...s })),
    iceTransportPolicy: forceRelay ? "relay" : "all",
  };
}

export class SignalingClient {
  private readonly wsUrl: string;
  private readonly httpUrl: string;
  private readonly wsFactory: (url: string) => WebSocketLike;
  private readonly fetchFn: typeof fetch;
  private readonly baseReconnectMs: number;
  private readonly maxReconnectMs: number;
  private readonly permanentCloseCodes: Set<number>;

  private ws: WebSocketLike | null = null;
  private status: SignalingStatus = "disconnected";
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private closedByCaller = false;
  private readonly outboundQueue: string[] = [];

  private readonly messageHandlers = new Set<(msg: SignalingMessage) => void>();
  private readonly statusHandlers = new Set<(status: SignalingStatus) => void>();
  private readonly openHandlers = new Set<() => void>();
  private readonly permanentCloseHandlers = new Set<(code: number, reason: string) => void>();

  public constructor(options: SignalingClientOptions = {}) {
    const defaults = getDefaultSignalingUrls();
    this.wsUrl = options.wsUrl ?? defaults.wsUrl;
    this.httpUrl = options.httpUrl ?? defaults.httpUrl;
    this.wsFactory =
      options.webSocketFactory ?? ((url) => new WebSocket(url) as unknown as WebSocketLike);
    this.fetchFn = options.fetchFn ?? fetch;
    this.baseReconnectMs = options.baseReconnectMs ?? 500;
    this.maxReconnectMs = options.maxReconnectMs ?? 15_000;
    this.permanentCloseCodes = new Set(options.permanentCloseCodes ?? [4000, 4001, 4002]);
  }

  public getStatus(): SignalingStatus {
    return this.status;
  }

  public getIceServers(): Promise<IceServersResponse> {
    return fetchIceServers(this.httpUrl, this.fetchFn);
  }

  public onMessage(handler: (msg: SignalingMessage) => void): () => void {
    this.messageHandlers.add(handler);
    return () => this.messageHandlers.delete(handler);
  }

  public onStatusChange(handler: (status: SignalingStatus) => void): () => void {
    this.statusHandlers.add(handler);
    return () => this.statusHandlers.delete(handler);
  }

  public onOpen(handler: () => void): () => void {
    this.openHandlers.add(handler);
    return () => this.openHandlers.delete(handler);
  }

  public onPermanentClose(handler: (code: number, reason: string) => void): () => void {
    this.permanentCloseHandlers.add(handler);
    return () => this.permanentCloseHandlers.delete(handler);
  }

  private setStatus(next: SignalingStatus): void {
    if (this.status === next) return;
    this.status = next;
    for (const handler of this.statusHandlers) {
      handler(next);
    }
  }

  public connect(): void {
    if (this.closedByCaller || this.status === "permanently_closed") {
      return;
    }
    if (this.ws && (this.ws.readyState === 0 || this.ws.readyState === 1)) {
      return;
    }
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.setStatus("connecting");
    const ws = this.wsFactory(this.wsUrl);
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.reconnectAttempt = 0;
      this.setStatus("connected");
      while (this.outboundQueue.length > 0 && ws.readyState === 1) {
        const frame = this.outboundQueue.shift();
        if (frame !== undefined) {
          ws.send(frame);
        }
      }
      for (const handler of this.openHandlers) {
        handler();
      }
    };

    ws.onmessage = (ev) => {
      if (typeof ev.data !== "string") {
        return;
      }
      const parsed = parseSignalingMessage(ev.data);
      if (!parsed) {
        return;
      }
      for (const handler of this.messageHandlers) {
        handler(parsed);
      }
    };

    ws.onerror = () => {
      // Errors trigger onclose which handles backoff
    };

    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      const code = ev.code ?? 1006;
      const reason = ev.reason ?? "";

      if (this.closedByCaller || this.permanentCloseCodes.has(code)) {
        this.setStatus("permanently_closed");
        for (const handler of this.permanentCloseHandlers) {
          handler(code, reason);
        }
        return;
      }

      this.setStatus("disconnected");
      const exp = Math.min(this.maxReconnectMs, this.baseReconnectMs * 2 ** this.reconnectAttempt);
      this.reconnectAttempt += 1;
      const jitter = Math.floor(Math.random() * Math.min(500, exp * 0.25));
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = null;
        this.connect();
      }, exp + jitter);
    };
  }

  public send(msg: SignalingMessage): void {
    const serialized = serializeBoundedMessage(msg);
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(serialized);
    } else if (!this.closedByCaller && this.status !== "permanently_closed") {
      this.outboundQueue.push(serialized);
    }
  }

  public close(): void {
    this.closedByCaller = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.outboundQueue.length = 0;
    if (this.ws) {
      const socket = this.ws;
      this.ws = null;
      socket.close(1000, "Client closed");
    }
    this.setStatus("permanently_closed");
  }
}
