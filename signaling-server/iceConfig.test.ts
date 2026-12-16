import { describe, expect, it, vi } from "vitest";
import { FALLBACK_STUN_SERVERS, ICE_CACHE_TTL_MS, IceConfigProvider } from "./iceConfig.js";

describe("IceConfigProvider", () => {
  it("falls back to public STUN with warning when Metered credentials are absent", async () => {
    const warnings: string[] = [];
    const provider = new IceConfigProvider({
      meteredAppName: "",
      meteredApiKey: "",
      warnFn: (m) => warnings.push(m),
    });

    const result = await provider.getIceServers();
    expect(result.hasTurn).toBe(false);
    expect(result.iceServers).toEqual(FALLBACK_STUN_SERVERS);
    expect(warnings.length).toBe(1);
  });

  it("fetches and caches Metered TURN credentials without leaking API key on errors", async () => {
    let now = 10_000;
    const secretKey = "super-secret-metered-key-12345";
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => [
        { urls: "stun:stun.relay.metered.ca:80" },
        {
          urls: "turns:global.relay.metered.ca:443?transport=tcp",
          username: "u1",
          credential: "p1",
        },
      ],
    })) as unknown as typeof fetch;

    const provider = new IceConfigProvider({
      meteredAppName: "myquizapp",
      meteredApiKey: secretKey,
      fetchFn: fetchMock,
      nowFn: () => now,
    });

    const first = await provider.getIceServers();
    expect(first.hasTurn).toBe(true);
    expect(first.iceServers).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Cached within 5 minutes
    now += ICE_CACHE_TTL_MS - 1000;
    const second = await provider.getIceServers();
    expect(second).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Expired after 5 minutes; simulate fetch failure and verify secret is never logged
    now += 2000;
    const warnings: string[] = [];
    const failProvider = new IceConfigProvider({
      meteredAppName: "myquizapp",
      meteredApiKey: secretKey,
      fetchFn: vi.fn(async () => {
        throw new Error(`network fail for ${secretKey}`);
      }) as unknown as typeof fetch,
      warnFn: (m) => warnings.push(m),
    });

    const fallback = await failProvider.getIceServers();
    expect(fallback.hasTurn).toBe(false);
    expect(fallback.iceServers).toEqual(FALLBACK_STUN_SERVERS);
    expect(warnings[0]).not.toContain(secretKey);
  });
});
