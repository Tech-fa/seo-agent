import type { PackChangeEvidence } from '../../../core/sdk';
import type { TotalsSource } from '../search-console/totals';
import type { DailySeriesPoint, QueryEvidence, SeoRankBaseline } from './types';

export function buildRankEvidence(params: {
  baseline: SeoRankBaseline;
  perQuery: QueryEvidence[];
  dailySeries: DailySeriesPoint[];
  control: {
    baseline: { clicks: number; impressions: number; position: number };
    window: { clicks: number; impressions: number; position: number };
  };
  page: {
    baseline: { clicks: number; impressions: number; position: number };
    window: { clicks: number; impressions: number; position: number };
  };
  source: { page: TotalsSource; control: TotalsSource };
  /** Clicks for which Google does not name the query. Unknown without totals. */
  hiddenClickShare?: { baseline: number; window: number };
  verdict: string;
}): PackChangeEvidence {
  const before = {
    page: params.baseline.page,
    period: {
      start: params.baseline.baselineStart,
      end: params.baseline.baselineEnd,
    },
    queries: params.perQuery.map((q) => ({
      query: q.query,
      clicks: q.baseline.clicks,
      impressions: q.baseline.impressions,
      position: q.baseline.position,
    })),
    total: params.page.baseline,
    control: params.control.baseline,
    source: params.source,
    hiddenClickShare: params.hiddenClickShare?.baseline,
  };
  const after = {
    queries: params.perQuery.map((q) => ({
      query: q.query,
      clicks: q.window.clicks,
      impressions: q.window.impressions,
      position: q.window.position,
    })),
    total: params.page.window,
    control: params.control.window,
    source: params.source,
    hiddenClickShare: params.hiddenClickShare?.window,
    dailySeries: params.dailySeries,
  };
  return {
    before,
    after,
    perQuery: params.perQuery,
    dailySeries: params.dailySeries,
    summary: `Verdict ${params.verdict} for ${params.baseline.page}`,
  };
}