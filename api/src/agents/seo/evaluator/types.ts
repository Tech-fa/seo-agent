import type { TotalsSource } from '../search-console/totals';

export const SEO_CHANGE_LIVE_COLLECTION = 'seo_change_live' as const;
export const SEO_LANDING_METRICS_COLLECTION = 'seo_landing_metrics' as const;

export const BASELINE_DAYS = 28;
export const MIN_QUERY_IMPRESSIONS = 10;
export const WINDOW_FALLBACK_DAYS = 7;
export const WINDOW_LENGTH_DAYS = 21;

export type SeoChangeKind = 'page' | 'newPage';

export interface QueryMetrics {
  query: string;
  clicks: number;
  impressions: number;
  position: number;
}

export interface PeriodTotals {
  clicks: number;
  impressions: number;
  position: number;
}

export interface SeoRankBaseline {
  page: string;
  kind: SeoChangeKind;
  commitAt: string;
  baselineStart: string;
  baselineEnd: string;
  queries: QueryMetrics[];
  total: PeriodTotals;
  /** Missing on baselines stored before there were totals. */
  source?: TotalsSource;
  trackedQueryStrings: string[];
}

export interface LiveExpectation {
  kind: SeoChangeKind;
  url: string;
  check:
    | { type: 'title'; value: string }
    | { type: 'meta'; name: string; value: string }
    | { type: 'jsonLd'; path: string; value: unknown }
    | { type: 'link'; href: string; text?: string }
    | { type: 'newPage'; title?: string };
}

export interface MeasurementThresholds {
  positionWorsenBeyondControl: number;
  clicksDropPercentBeyondControl: number;
  minImpressionsInWindow: number;
}

export interface DailySeriesPoint {
  date: string;
  clicks: number;
  impressions: number;
  position: number;
}

export interface QueryEvidence extends QueryMetrics {
  baseline: QueryMetrics;
  window: QueryMetrics;
}

export interface VerdictMetricsInput {
  pageBaseline: PeriodTotals;
  pageWindow: PeriodTotals;
  controlBaseline: PeriodTotals;
  controlWindow: PeriodTotals;
  thresholds: MeasurementThresholds;
}

export interface NewPageVerdictInput {
  queries: string[];
  existingPages: Array<{
    page: string;
    baselineClicks: number;
    windowClicks: number;
  }>;
  controlBaselineClicks: number;
  controlWindowClicks: number;
  thresholds: MeasurementThresholds;
  windowImpressions: number;
}