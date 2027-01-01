import type { PackSummaryContext, PackWeeklySummaryProvider } from '../../../core/sdk';
import { addDays, formatIsoDate, parseIsoDate } from './dates';
import { getPullState, maxStoredRankingDate } from './rankings-store';
import { SEO_RANKINGS_COLLECTION, type SeoRankingRow } from './types';

interface Totals {
  clicks: number;
  impressions: number;
  /** Null without impressions. */
  position: number | null;
}

/** Totals of the seven days that end on `lastDay`, or null when no figures are stored for them. */
function weekTotals(ctx: PackSummaryContext, lastDay: string): Totals | null {
  const rows = ctx.store.find(SEO_RANKINGS_COLLECTION, {
    instanceId: ctx.instanceId,
    filters: [
      { path: 'date', op: 'gt', value: formatIsoDate(addDays(parseIsoDate(lastDay), -7)) },
      { path: 'date', op: 'lte', value: lastDay },
    ],
  }) as unknown as SeoRankingRow[];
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
  const lastDay = maxStoredRankingDate(ctx.store, ctx.instanceId);
  const current = lastDay && weekTotals(ctx, lastDay);
  if (!current) {
    return [];
  }
  const before = weekTotals(ctx, formatIsoDate(addDays(parseIsoDate(lastDay), -7)));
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
    'Google leaves out rare searches here, so Search Console can show higher totals.',
  ];
}

export const seoWeeklySummaryProvider: PackWeeklySummaryProvider = {
  title: 'Google Search',
  lines: weeklySearchLines,
};
