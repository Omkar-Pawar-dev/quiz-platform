/**
 * Computes the host-authoritative question deadline timestamp in ms.
 */
export function computeQuestionEndsAtMs(startMs: number, limitSec: number): number {
  const safeLimit = Number.isFinite(limitSec) ? Math.max(0, limitSec) : 0;
  return startMs + safeLimit * 1000;
}

/**
 * Clamps raw elapsed milliseconds into [0, max(0, durationMs)].
 */
export function clampElapsedMs(rawElapsedMs: number, durationMs: number): number {
  const safeDuration = Number.isFinite(durationMs) ? Math.max(0, durationMs) : 0;
  if (!Number.isFinite(rawElapsedMs)) {
    return 0;
  }
  return Math.min(safeDuration, Math.max(0, rawElapsedMs));
}

/**
 * Computes remaining milliseconds until deadline using host clock time.
 */
export function computeRemainingMs(endsAtMs: number | null, hostNowMs: number): number {
  if (endsAtMs === null || !Number.isFinite(endsAtMs) || !Number.isFinite(hostNowMs)) {
    return 0;
  }
  return Math.max(0, endsAtMs - hostNowMs);
}

/**
 * Estimates host-minus-client clock offset (ms) using NTP-style midpoint
 * and exponential moving average smoothing when a previous estimate exists.
 */
export function estimateClockOffsetMs(
  clientSentAtMs: number,
  hostNowMs: number,
  clientReceivedAtMs: number,
  previousOffsetMs?: number | null,
  alpha = 0.3
): number {
  const midpoint = (clientSentAtMs + clientReceivedAtMs) / 2;
  const sampleOffset = hostNowMs - midpoint;
  if (previousOffsetMs === undefined || previousOffsetMs === null || !Number.isFinite(previousOffsetMs)) {
    return sampleOffset;
  }
  const safeAlpha = Number.isFinite(alpha) ? Math.min(1, Math.max(0, alpha)) : 0.3;
  return previousOffsetMs + safeAlpha * (sampleOffset - previousOffsetMs);
}
