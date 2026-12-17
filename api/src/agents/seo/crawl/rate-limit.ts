export function createRateLimiter(requestsPerSecond: number) {
  const intervalMs = 1000 / requestsPerSecond;
  let last = 0;
  let chain: Promise<void> = Promise.resolve();

  const wait = async (): Promise<void> => {
    chain = chain.then(async () => {
      const now = Date.now();
      const next = Math.max(last + intervalMs, now);
      const delay = next - now;
      if (delay > 0) {
        await new Promise((r) => setTimeout(r, delay));
      }
      last = Date.now();
    });
    await chain;
  };

  return { wait };
}

export async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let index = 0;

  async function worker(): Promise<void> {
    while (true) {
      const i = index;
      index += 1;
      if (i >= items.length) {
        return;
      }
      results[i] = await fn(items[i] as T);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () =>
    worker(),
  );
  await Promise.all(workers);
  return results;
}