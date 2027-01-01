import { lookup } from 'node:dns/promises';
import { setTimeout as wait } from 'node:timers/promises';
import type { HostStatus } from './wrong-domain';

const TIMEOUT_MS = 5000;

async function lookupOnce(hostname: string): Promise<HostStatus> {
  const stop = new AbortController();
  try {
    return await Promise.race([
      lookup(hostname).then((): HostStatus => 'ok'),
      wait<HostStatus>(TIMEOUT_MS, 'unknown', { signal: stop.signal }),
    ]);
  } catch (error) {
    const { code } = error as { code?: string };
    return code === 'ENOTFOUND' || code === 'ENODATA' ? 'missing' : 'unknown';
  } finally {
    stop.abort();
  }
}

/** Asks DNS whether a host exists. A "no" is asked twice, because DNS can hiccup. */
export async function resolveHost(hostname: string): Promise<HostStatus> {
  const first = await lookupOnce(hostname);
  if (first !== 'missing') {
    return first;
  }
  await wait(500);
  return lookupOnce(hostname);
}
