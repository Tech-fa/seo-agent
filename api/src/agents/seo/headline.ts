import type { IStoreService } from '../../core/sdk';
import { findSiteRows, lastDays, totalsSource } from './search-console/totals';

export interface SeoHeadlineMetric {
  label: string;
  value: number;
  trend: number;
  previousValue: number;
}

interface RankingDoc {
  date?: string;
  clicks?: number;
}

function parseDateKey(date: string): number {
  return Date.parse(date.length === 10 ? `${date}T00:00:00Z` : date);
}

export function computeSeoHeadlineFromRows(
  rows: RankingDoc[],
  now = new Date(),
): SeoHeadlineMetric {
  const end = now.getTime();
  const msDay = 86_400_000;
  const currentStart = end - 28 * msDay;
  const previousStart = end - 56 * msDay;

  let current = 0;
  let previous = 0;

  for (const row of rows) {
    if (!row.date || typeof row.clicks !== 'number') {
      continue;
    }
    const t = parseDateKey(row.date);
    if (t >= currentStart && t < end) {
      current += row.clicks;
    } else if (t >= previousStart && t < currentStart) {
      previous += row.clicks;
    }
  }

  const trend =
    previous === 0 ? (current > 0 ? 100 : 0) : ((current - previous) / previous) * 100;

  return {
    label: '28-day organic clicks',
    value: current,
    previousValue: previous,
    trend: Math.round(trend * 10) / 10,
  };
}

export function computeSeoHeadline(
  store: IStoreService,
  instanceId: string,
  now = new Date(),
): SeoHeadlineMetric {
  const range = lastDays(57, now);
  const source = totalsSource(store, instanceId, range.start);
  return computeSeoHeadlineFromRows(
    findSiteRows(store, instanceId, range, source) as RankingDoc[],
    now,
  );
}
