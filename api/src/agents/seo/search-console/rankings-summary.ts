import type { PackSummaryContext } from '../../../core/sdk';
import { addDays, formatIsoDate } from './dates';
import { getPullState } from './rankings-store';
import { SEO_RANKINGS_COLLECTION } from './types';

interface RankingDoc {
  page?: string;
  date?: string;
  clicks?: number;
}

function clicksByPage(
  rows: RankingDoc[],
  startMs: number,
  endMs: number,
): Map<string, number> {
  const map = new Map<string, number>();
  for (const row of rows) {
    if (!row.page || !row.date || typeof row.clicks !== 'number') {
      continue;
    }
    const t = Date.parse(`${row.date}T00:00:00Z`);
    if (t < startMs || t >= endMs) {
      continue;
    }
    map.set(row.page, (map.get(row.page) ?? 0) + row.clicks);
  }
  return map;
}

export async function summarizeSearchConsoleRankings(
  ctx: PackSummaryContext,
): Promise<string> {
  const docs = ctx.store.find(SEO_RANKINGS_COLLECTION, {
    filters: [{ path: 'instanceId', op: 'eq', value: ctx.instanceId }],
    limit: 100_000,
  }) as RankingDoc[];

  const now = new Date();
  const endMs = now.getTime();
  const msDay = 86_400_000;
  const currentStart = endMs - 28 * msDay;
  const previousStart = endMs - 56 * msDay;

  const current = clicksByPage(docs, currentStart, endMs);
  const previous = clicksByPage(docs, previousStart, currentStart);

  const topPages = [...current.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([page, clicks]) => `${page} (${clicks} clicks)`);

  const movers = [...current.entries()]
    .map(([page, clicks]) => {
      const prev = previous.get(page) ?? 0;
      return { page, delta: clicks - prev, clicks };
    })
    .filter((row) => row.delta !== 0)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, 3)
    .map(
      (row) =>
        `${row.page} (${row.delta >= 0 ? '+' : ''}${row.delta} clicks vs prior 28d)`,
    );

  const pull = getPullState(ctx.store, ctx.instanceId);
  const dataThrough =
    pull.dataThrough ?? formatIsoDate(addDays(now, -3));
  const freshness = `Data through ${dataThrough} (~2–3 day Search Console lag).`;

  return [
    `Top pages (28d): ${topPages.length > 0 ? topPages.join('; ') : 'none yet'}`,
    movers.length > 0 ? `Movers: ${movers.join('; ')}` : 'Movers: none yet',
    freshness,
  ].join('\n');
}