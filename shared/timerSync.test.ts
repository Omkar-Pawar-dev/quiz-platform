import { describe, expect, it } from "vitest";
import {
  clampElapsedMs,
  computeQuestionEndsAtMs,
  computeRemainingMs,
  estimateClockOffsetMs,
} from "./timerSync.js";

describe("timerSync", () => {
  it("computes question deadline and clamps negative limits to zero", () => {
    expect(computeQuestionEndsAtMs(10_000, 30)).toBe(40_000);
    expect(computeQuestionEndsAtMs(10_000, -5)).toBe(10_000);
    expect(computeQuestionEndsAtMs(10_000, 0)).toBe(10_000);
  });

  it("clamps elapsed time between 0 and durationMs", () => {
    expect(clampElapsedMs(-250, 30_000)).toBe(0);
    expect(clampElapsedMs(12_345, 30_000)).toBe(12_345);
    expect(clampElapsedMs(45_000, 30_000)).toBe(30_000);
    expect(clampElapsedMs(5_000, -10)).toBe(0);
  });

  it("computes remaining time and handles null or expired deadlines", () => {
    expect(computeRemainingMs(null, 15_000)).toBe(0);
    expect(computeRemainingMs(40_000, 39_500)).toBe(500);
    expect(computeRemainingMs(40_000, 40_000)).toBe(0);
    expect(computeRemainingMs(40_000, 42_000)).toBe(0);
  });

  it("estimates clock offset and smooths with exponential moving average", () => {
    // Client clock is 500ms behind host: sent=1000, received=1100 -> midpoint=1050, host=1550 -> offset=+500
    const first = estimateClockOffsetMs(1000, 1550, 1100);
    expect(first).toBe(500);

    // Next sample suggests +600 offset; with alpha=0.3 -> 500 + 0.3*(600-500) = 530
    const second = estimateClockOffsetMs(2000, 2650, 2100, first, 0.3);
    expect(second).toBe(530);

    // Negative skew: client clock ahead of host by 250ms
    const ahead = estimateClockOffsetMs(5000, 4800, 5100);
    expect(ahead).toBe(-250);
  });
});
