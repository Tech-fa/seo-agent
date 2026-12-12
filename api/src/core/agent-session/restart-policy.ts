export const RESTART_BACKOFF_MS = [10_000, 60_000, 300_000] as const;
export const RESTART_WINDOW_MS = 60 * 60 * 1000;
/** Fourth failure within the window makes the instance wait (D3). */
export const MAX_FAILURES_BEFORE_UNSTABLE = 4;

/** Returns delay before next restart attempt, or null when unstable. */
export function nextRestartDelayMs(
  failureTimestamps: number[],
  now = Date.now(),
): number | null {
  const recent = failureTimestamps.filter(
    (t) => now - t < RESTART_WINDOW_MS,
  );
  if (recent.length >= MAX_FAILURES_BEFORE_UNSTABLE) {
    return null;
  }
  const index = Math.min(
    Math.max(recent.length - 1, 0),
    RESTART_BACKOFF_MS.length - 1,
  );
  return RESTART_BACKOFF_MS[index];
}

export function shouldMarkSessionUnstable(
  failureTimestamps: number[],
  now = Date.now(),
): boolean {
  const recent = failureTimestamps.filter(
    (t) => now - t < RESTART_WINDOW_MS,
  );
  return recent.length >= MAX_FAILURES_BEFORE_UNSTABLE;
}