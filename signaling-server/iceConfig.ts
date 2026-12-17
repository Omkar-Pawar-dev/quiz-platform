import type { IceServerConfig, IceServersResponse } from "@quiz-platform/shared";
import { isPlainObject } from "@quiz-platform/shared";

export const ICE_CACHE_TTL_MS = 5 * 60 * 1000;
export const METERED_FETCH_TIMEOUT_MS = 5000;

export const FALLBACK_STUN_SERVERS: IceServerConfig[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
];

export interface IceConfigOptions {
  meteredAppName?: string;
  meteredApiKey?: string;
  meteredRegion?: string;
  fetchFn?: typeof fetch;
  nowFn?: () => number;
  warnFn?: (msg: string) => void;
}

function isValidIceServerEntry(item: unknown): item is IceServerConfig {
  if (!isPlainObject(item)) {
    return false;
  }
  const hasUrls =
    typeof item.urls === "string" ||
    (Array.isArray(item.urls) &&
      item.urls.length > 0 &&
      item.urls.every((u) => typeof u === "string"));
  if (!hasUrls) {
    return false;
  }
  if (item.username !== undefined && typeof item.username !== "string") {
    return false;
  }
  if (item.credential !== undefined && typeof item.credential !== "string") {
    return false;
  }
  return true;
}

function containsTurnServer(servers: IceServerConfig[]): boolean {
  for (const s of servers) {
    const urls = Array.isArray(s.urls) ? s.urls : [s.urls];
    if (urls.some((u) => u.startsWith("turn:") || u.startsWith("turns:"))) {
      return true;
    }
  }
  return false;
}

export class IceConfigProvider {
  private readonly appName: string;
  private readonly apiKey: string;
  private readonly region: string;
  private readonly fetchFn: typeof fetch;
  private readonly nowFn: () => number;
  private readonly warnFn: (msg: string) => void;
  private cached: { response: IceServersResponse; expiresAtMs: number } | null = null;
  private warnedNoTurn = false;

  public constructor(opts: IceConfigOptions = {}) {
    this.appName = (opts.meteredAppName ?? process.env.METERED_APP_NAME ?? "").trim();
    this.apiKey = (opts.meteredApiKey ?? process.env.METERED_TURN_API_KEY ?? "").trim();
    this.region = (opts.meteredRegion ?? process.env.METERED_TURN_REGION ?? "").trim();
    this.fetchFn = opts.fetchFn ?? fetch;
    this.nowFn = opts.nowFn ?? Date.now;
    this.warnFn = opts.warnFn ?? ((msg) => console.warn(msg));
  }

  public isTurnConfigured(): boolean {
    return this.appName.length > 0 && this.apiKey.length > 0;
  }

  public async getIceServers(): Promise<IceServersResponse> {
    const now = this.nowFn();
    if (this.cached && now < this.cached.expiresAtMs) {
      return this.cached.response;
    }

    if (!this.isTurnConfigured()) {
      if (!this.warnedNoTurn) {
        this.warnedNoTurn = true;
        this.warnFn(
          "[iceConfig] METERED_APP_NAME / METERED_TURN_API_KEY not configured; falling back to public STUN only."
        );
      }
      return {
        iceServers: FALLBACK_STUN_SERVERS.map((s) => ({ ...s })),
        hasTurn: false,
        ttlSec: 60,
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), METERED_FETCH_TIMEOUT_MS);

    try {
      const regionParam = this.region ? `&region=${encodeURIComponent(this.region)}` : "";
      const url = `https://${encodeURIComponent(
        this.appName
      )}.metered.live/api/v1/turn/credentials?apiKey=${encodeURIComponent(
        this.apiKey
      )}${regionParam}`;

      const res = await this.fetchFn(url, {
        method: "GET",
        signal: controller.signal,
      });

      if (!res.ok) {
        throw new Error(`Metered TURN API returned status ${res.status}`);
      }

      const json: unknown = await res.json();
      if (!Array.isArray(json)) {
        throw new Error("Metered TURN API returned non-array payload");
      }

      const validServers: IceServerConfig[] = [];
      for (const entry of json) {
        if (isValidIceServerEntry(entry)) {
          validServers.push({
            urls: Array.isArray(entry.urls) ? [...entry.urls] : entry.urls,
            ...(entry.username !== undefined ? { username: entry.username } : {}),
            ...(entry.credential !== undefined ? { credential: entry.credential } : {}),
          });
        }
      }

      if (validServers.length === 0) {
        throw new Error("Metered TURN API returned zero valid ICE entries");
      }

      const response: IceServersResponse = {
        iceServers: validServers,
        hasTurn: containsTurnServer(validServers),
        ttlSec: Math.floor(ICE_CACHE_TTL_MS / 1000),
      };
      this.cached = {
        response,
        expiresAtMs: now + ICE_CACHE_TTL_MS,
      };
      return response;
    } catch (err) {
      const safeReason = err instanceof Error ? err.name : "FetchError";
      this.warnFn(
        `[iceConfig] Failed to fetch Metered TURN credentials (${safeReason}); falling back to public STUN.`
      );
      return {
        iceServers: FALLBACK_STUN_SERVERS.map((s) => ({ ...s })),
        hasTurn: false,
        ttlSec: 30,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
