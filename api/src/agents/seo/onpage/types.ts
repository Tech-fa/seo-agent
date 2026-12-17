import type { SeoRankingRow } from '../search-console/types';

export type { SeoRankingRow };

export const ONPAGE_WINDOW_DAYS = 28;
export const WEAK_CTR_RATIO = 0.7;
export const MIN_IMPRESSIONS_FOR_WEAK = 200;
export const MIN_IMPRESSIONS_CANNIBAL = 50;
export const MIN_ALTERNATING_DAYS_CANNIBAL = 5;
export const MAX_LINK_CANDIDATES = 3;

export interface PageQueryAggregate {
  page: string;
  query: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface ImportantUrlRow {
  url: string;
  clicks: number;
  impressions: number;
  keyEvents: number;
}

export interface CtrGapQuery {
  query: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
  band: number;
  bandMedianCtr: number;
  weak: boolean;
}

export interface CtrGapResult {
  url: string;
  impressions28d: number;
  queries: CtrGapQuery[];
  weakTitleOrMeta: boolean;
}

export interface LinkCandidate {
  url: string;
  clicks: number;
  impressions: number;
  sharedQueries: string[];
  sharedHeadings: string[];
}

export interface CannibalizationPair {
  query: string;
  urlA: string;
  urlB: string;
  impressionsA: number;
  impressionsB: number;
  alternatingDays: number;
  keepUrl: string;
  differentiateUrl: string;
  redirectRecommendation: string;
}

export interface OnpageReview {
  url: string;
  title: string | null;
  description: string | null;
  h1: string | null;
  headings: string[];
  internalLinks: { href: string; anchor: string }[];
  jsonLdTypes: string[];
}

export interface AnalyticsPathRow {
  path: string;
  keyEventsOrganic: number;
}

export interface PageFactsRow {
  finalUrl: string;
  title: string | null;
  description: string | null;
  h1s: string[];
  headings: string[];
  internalLinks: { href: string; anchor: string }[];
  jsonLd: { parsed?: unknown }[];
}