import type { IStoreService } from '../../core/sdk';
import { isInPeriod, lastDayWithFigures, periodsUntil } from './search-console/periods';
import { findSiteRows, totalsSource } from './search-console/totals';

const LABEL = '28-day organic clicks';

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

/** Compares the 28 days that end on `lastDay` with the 28 days before. */
export function computeSeoHeadlineFromRows(
  rows: RankingDoc[],
  lastDay: string,
): SeoHeadlineMetric {
  const periods = periodsUntil(lastDay);
  let current = 0;
  let previous = 0;

  for (const row of rows) {
    if (!row.date || typeof row.clicks !== 'number') {
      continue;
    }
    if (isInPeriod(row.date, periods.current)) {
      current += row.clicks;
    } else if (isInPeriod(row.date, periods.previous)) {
      previous += row.clicks;
    }
  }

  const trend =
    previous === 0 ? (current > 0 ? 100 : 0) : ((current - previous) / previous) * 100;

  return {
    label: LABEL,
    value: current,
    previousValue: previous,
    trend: Math.round(trend * 10) / 10,
  };
}

export function computeSeoHeadline(
  store: IStoreService,
  instanceId: string,
): SeoHeadlineMetric {
  const lastDay = lastDayWithFigures(store, instanceId);
  if (!lastDay) {
    return { label: LABEL, value: 0, previousValue: 0, trend: 0 };
  }
  const range = { start: periodsUntil(lastDay).previous.startDate, end: lastDay };
  const source = totalsSource(store, instanceId, range.start);
  return computeSeoHeadlineFromRows(
    findSiteRows(store, instanceId, range, source) as RankingDoc[],
    lastDay,
  );
}
