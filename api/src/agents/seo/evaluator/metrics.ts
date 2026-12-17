import type { DailySeriesPoint, PeriodTotals, QueryMetrics } from './types';

export function weightedPosition(
  impressions: number,
  positionSum: number,
): number {
  return impressions > 0 ? positionSum / impressions : 0;
}

export function aggregateRankingsRows(
  rows: Array<{
    clicks?: unknown;
    impressions?: unknown;
    position?: unknown;
  }>,
): PeriodTotals {
  let clicks = 0;
  let impressions = 0;
  let positionSum = 0;
  for (const row of rows) {
    const imp = Number(row.impressions ?? 0);
    const pos = Number(row.position ?? 0);
    clicks += Number(row.clicks ?? 0);
    impressions += imp;
    positionSum += pos * imp;
  }
  return {
    clicks,
    impressions,
    position: weightedPosition(impressions, positionSum),
  };
}

export function aggregateByQuery(
  rows: Array<{
    query?: unknown;
    clicks?: unknown;
    impressions?: unknown;
    position?: unknown;
  }>,
): Map<string, PeriodTotals & { positionSum: number }> {
  const map = new Map<string, { clicks: number; impressions: number; positionSum: number }>();
  for (const row of rows) {
    const query = String(row.query ?? '');
    if (!query) {
      continue;
    }
    const bucket = map.get(query) ?? { clicks: 0, impressions: 0, positionSum: 0 };
    const imp = Number(row.impressions ?? 0);
    bucket.clicks += Number(row.clicks ?? 0);
    bucket.impressions += imp;
    bucket.positionSum += Number(row.position ?? 0) * imp;
    map.set(query, bucket);
  }
  const out = new Map<string, PeriodTotals & { positionSum: number }>();
  for (const [query, bucket] of map) {
    out.set(query, {
      clicks: bucket.clicks,
      impressions: bucket.impressions,
      position: weightedPosition(bucket.impressions, bucket.positionSum),
      positionSum: bucket.positionSum,
    });
  }
  return out;
}

export function toQueryMetrics(
  query: string,
  totals: PeriodTotals,
): QueryMetrics {
  return {
    query,
    clicks: totals.clicks,
    impressions: totals.impressions,
    position: totals.position,
  };
}

export function percentDrop(baseline: number, window: number): number {
  if (baseline <= 0) {
    return 0;
  }
  return ((baseline - window) / baseline) * 100;
}

export function dailySeriesFromRows(
  rows: Array<{
    date?: unknown;
    clicks?: unknown;
    impressions?: unknown;
    position?: unknown;
  }>,
): DailySeriesPoint[] {
  const byDate = new Map<string, { clicks: number; impressions: number; positionSum: number }>();
  for (const row of rows) {
    const date = String(row.date ?? '');
    if (!date) {
      continue;
    }
    const bucket = byDate.get(date) ?? { clicks: 0, impressions: 0, positionSum: 0 };
    const imp = Number(row.impressions ?? 0);
    bucket.clicks += Number(row.clicks ?? 0);
    bucket.impressions += imp;
    bucket.positionSum += Number(row.position ?? 0) * imp;
    byDate.set(date, bucket);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, bucket]) => ({
      date,
      clicks: bucket.clicks,
      impressions: bucket.impressions,
      position: weightedPosition(bucket.impressions, bucket.positionSum),
    }));
}