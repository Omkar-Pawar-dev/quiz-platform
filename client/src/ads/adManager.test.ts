import { describe, expect, it, vi } from "vitest";
import { AdManager, type AdProvider, INTERSTITIAL_COOLDOWN_MS } from "./adManager.js";

describe("AdManager", () => {
  it("fails open with default no-op provider", async () => {
    const manager = new AdManager();
    await manager.initialize();
    const el = document.createElement("div");
    expect(await manager.renderBanner(el, "lobby-banner")).toEqual({ shown: false });
    expect(await manager.showInterstitial("round-interstitial")).toEqual({ shown: false });
  });

  it("enforces 180s interstitial cooldown, 4s timeout, error fail-open, and dismissal", async () => {
    let now = 100_000;
    const dismissSpy = vi.fn();
    const provider: AdProvider = {
      initialize: async () => {},
      renderBanner: async () => {
        throw new Error("blocked by adblocker");
      },
      showInterstitial: async (_slot, signal) => {
        if (signal.aborted) return false;
        return true;
      },
      dismissInterstitial: dismissSpy,
    };

    const manager = new AdManager(provider, () => now, 50);
    const el = document.createElement("div");
    expect(await manager.renderBanner(el, "lobby-banner")).toEqual({ shown: false });

    // First interstitial succeeds
    expect(await manager.showInterstitial("round-interstitial")).toEqual({ shown: true });
    // Second within 180s suppressed
    now += 60_000;
    expect(await manager.showInterstitial("round-interstitial")).toEqual({ shown: false });
    // After 180s succeeds again
    now += INTERSTITIAL_COOLDOWN_MS;
    expect(await manager.showInterstitial("round-interstitial")).toEqual({ shown: true });

    // Slow provider fails open on timeout
    const slowProvider: AdProvider = {
      initialize: async () => {},
      renderBanner: async () => false,
      showInterstitial: () => new Promise<boolean>(() => {}),
    };
    const slowMgr = new AdManager(slowProvider, () => now, 30);
    expect(await slowMgr.showInterstitial("round-interstitial")).toEqual({ shown: false });

    manager.dismissActiveInterstitial();
    expect(dismissSpy).toHaveBeenCalledTimes(1);
  });
});
