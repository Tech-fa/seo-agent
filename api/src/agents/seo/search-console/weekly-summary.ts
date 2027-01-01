import type { PackSummaryContext, PackWeeklySummaryProvider } from '../../../core/sdk';
import { addDays, formatIsoDate, parseIsoDate } from './dates';
import { getPullState, maxStoredRankingDate } from './rankings-store';
import { findSiteRows, getTotalsState, totalsSource, type TotalsSource } from './totals';
import type { SeoRankingRow } from './types';

interface Totals {
  clicks: number;
  impressions: number;
  /** Null without impressions. */
  position: number | null;
}

const daysBefore = (date: string, days: number): string =>
  formatIsoDate(addDays(parseIsoDate(date), -days));

/** Totals of the seven days that end on `lastDay`, or null when no figures are stored for them. */
function weekTotals(ctx: PackSummaryContext, lastDay: string, source: TotalsSource): Totals | null {
  const rows = findSiteRows(
    ctx.store,
    ctx.instanceId,
    { start: daysBefore(lastDay, 6), end: lastDay },
    source,
  ) as unknown as SeoRankingRow[];
  if (rows.length === 0) {
    return null;
  }
  const sum = (value: (row: SeoRankingRow) => number) =>
    rows.reduce((total, row) => total + value(row), 0);
  const impressions = sum((row) => row.impressions);
  return {
    clicks: sum((row) => row.clicks),
    impressions,
    position:
      impressions > 0
        ? sum((row) => row.position * row.impressions) / impressions
        : null,
  };
}

async function weeklySearchLines(ctx: PackSummaryContext): Promise<string[]> {
  // Google's figures are two to three days behind, so both weeks count back from the last day with figures.
  const lastDay =
    getTotalsState(ctx.store, ctx.instanceId)?.through ??
    maxStoredRankingDate(ctx.store, ctx.instanceId);
  if (!lastDay) {
    return [];
  }
  const source = totalsSource(ctx.store, ctx.instanceId, daysBefore(lastDay, 13));
  const current = weekTotals(ctx, lastDay, source);
  if (!current) {
    return [];
  }
  const before = weekTotals(ctx, daysBefore(lastDay, 7), source);
  const compared = (value: (totals: Totals) => string) =>
    before ? `${value(current)} (week before: ${value(before)})` : value(current);
  const { dataThrough } = getPullState(ctx.store, ctx.instanceId);
  return [
    `Seven days up to ${lastDay}${before ? '' : '; there are no figures for the week before'}`,
    ...(dataThrough && dataThrough > lastDay
      ? [`Google has no visits or impressions for the days after that, up to ${dataThrough}`]
      : []),
    `Clicks: ${compared((totals) => String(totals.clicks))}`,
    `Impressions: ${compared((totals) => String(totals.impressions))}`,
    `Average position: ${compared((totals) => totals.position?.toFixed(1) ?? 'none')}`,
    ...(source === 'queries'
      ? ['Google leaves out rare searches here, so Search Console can show higher totals.']
      : []),
  ];
}

export const seoWeeklySummaryProvider: PackWeeklySummaryProvider = {
  title: 'Google Search',
  lines: weeklySearchLines,
};
