/** Backoff delays in ms (D3): five retries after the first attempt. */
export const BACKOFF_MS = [1_000, 2_000, 4_000, 8_000, 16_000] as const;

export const MAX_RETRIES = BACKOFF_MS.length;

export type RetryableHttpError = {
  statusCode: number;
};

export function isRetryableStatus(statusCode: number): boolean {
  return statusCode === 429 || statusCode >= 500;
}

export function jitteredDelayMs(baseMs: number): number {
  const jitter = Math.floor(Math.random() * (baseMs * 0.25));
  return baseMs + jitter;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export interface DailyQuotaLimiter {
  consume(key: string, limit: number): void;
}

export class InMemoryDailyQuotaLimiter implements DailyQuotaLimiter {
  private readonly counts = new Map<string, { day: string; count: number }>();

  consume(key: string, limit: number): void {
    const day = new Date().toISOString().slice(0, 10);
    const current = this.counts.get(key);
    if (!current || current.day !== day) {
      this.counts.set(key, { day, count: 1 });
      return;
    }
    if (current.count >= limit) {
      throw new QuotaExceededError(key, limit);
    }
    current.count += 1;
  }
}

export class QuotaExceededError extends Error {
  constructor(
    public readonly quotaKey: string,
    public readonly limit: number,
  ) {
    super(`Daily quota exceeded for ${quotaKey} (limit ${limit})`);
    this.name = 'QuotaExceededError';
  }
}

export interface RequestWithRetryOptions {
  quotaKey?: string;
  quotaPerDay?: number;
  quotaLimiter?: DailyQuotaLimiter;
  sleepFn?: (ms: number) => Promise<void>;
}

export async function requestWithRetry<T>(
  fn: () => Promise<T>,
  options: RequestWithRetryOptions = {},
): Promise<T> {
  const sleepFn = options.sleepFn ?? sleep;
  if (options.quotaKey && options.quotaPerDay) {
    const limiter = options.quotaLimiter ?? new InMemoryDailyQuotaLimiter();
    limiter.consume(options.quotaKey, options.quotaPerDay);
  }

  let attempt = 0;
  for (;;) {
    try {
      return await fn();
    } catch (error) {
      const status =
        typeof error === 'object' &&
        error !== null &&
        'statusCode' in error &&
        typeof (error as RetryableHttpError).statusCode === 'number'
          ? (error as RetryableHttpError).statusCode
          : null;
      if (status === null || !isRetryableStatus(status) || attempt >= MAX_RETRIES) {
        throw error;
      }
      const delay = jitteredDelayMs(BACKOFF_MS[attempt] ?? BACKOFF_MS.at(-1)!);
      attempt += 1;
      await sleepFn(delay);
    }
  }
}