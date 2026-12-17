export type AdSlot = "lobby-banner" | "round-interstitial";

export interface AdProvider {
  initialize(): Promise<void>;
  renderBanner(container: HTMLElement, slot: "lobby-banner"): Promise<boolean>;
  showInterstitial(slot: "round-interstitial", signal: AbortSignal): Promise<boolean>;
  dismissInterstitial?(): void;
}

export const INTERSTITIAL_COOLDOWN_MS = 180_000;
export const AD_LOAD_TIMEOUT_MS = 4_000;

export class NoopAdProvider implements AdProvider {
  public async initialize(): Promise<void> {}
  public async renderBanner(): Promise<boolean> {
    return false;
  }
  public async showInterstitial(): Promise<boolean> {
    return false;
  }
}

export class AdManager {
  private readonly provider: AdProvider;
  private readonly nowFn: () => number;
  private readonly timeoutMs: number;
  private initialized = false;
  private lastInterstitialAtMs: number | null = null;
  private activeController: AbortController | null = null;

  public constructor(
    provider: AdProvider = new NoopAdProvider(),
    nowFn: () => number = Date.now,
    timeoutMs = AD_LOAD_TIMEOUT_MS
  ) {
    this.provider = provider;
    this.nowFn = nowFn;
    this.timeoutMs = timeoutMs;
  }

  public async initialize(): Promise<void> {
    if (this.initialized) return;
    try {
      await Promise.race([
        this.provider.initialize(),
        new Promise<void>((resolve) => setTimeout(resolve, this.timeoutMs)),
      ]);
      this.initialized = true;
    } catch {
      this.initialized = false;
    }
  }

  public async renderBanner(
    container: HTMLElement | null,
    slot: "lobby-banner" = "lobby-banner"
  ): Promise<{ shown: boolean }> {
    if (!container || slot !== "lobby-banner") {
      return { shown: false };
    }
    if (!this.initialized) {
      await this.initialize();
    }
    try {
      const shown = await Promise.race([
        this.provider.renderBanner(container, slot),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), this.timeoutMs)),
      ]);
      return { shown: Boolean(shown) };
    } catch {
      return { shown: false };
    }
  }

  public async showInterstitial(
    slot: "round-interstitial" = "round-interstitial"
  ): Promise<{ shown: boolean }> {
    if (slot !== "round-interstitial") {
      return { shown: false };
    }
    const now = this.nowFn();
    if (
      this.lastInterstitialAtMs !== null &&
      now - this.lastInterstitialAtMs < INTERSTITIAL_COOLDOWN_MS
    ) {
      return { shown: false };
    }
    if (!this.initialized) {
      await this.initialize();
    }

    if (this.activeController) {
      this.dismissActiveInterstitial();
    }
    const controller = new AbortController();
    this.activeController = controller;

    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const shown = await Promise.race([
        this.provider.showInterstitial(slot, controller.signal),
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => {
            controller.abort();
            resolve(false);
          }, this.timeoutMs);
        }),
      ]);
      if (shown && !controller.signal.aborted) {
        this.lastInterstitialAtMs = this.nowFn();
        return { shown: true };
      }
      return { shown: false };
    } catch {
      return { shown: false };
    } finally {
      if (timer !== null) {
        clearTimeout(timer);
      }
      if (this.activeController === controller) {
        this.activeController = null;
      }
    }
  }

  public dismissActiveInterstitial(): void {
    if (this.activeController) {
      this.activeController.abort();
      this.activeController = null;
    }
    try {
      this.provider.dismissInterstitial?.();
    } catch {
      // fail open
    }
  }
}
