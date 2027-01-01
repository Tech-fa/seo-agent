import type { SeoRankingRow } from '../search-console/types';

export const GAP_WINDOW_DAYS = 90;
export const MIN_CLUSTER_IMPRESSIONS = 100;
export const MIN_BODY_WORDS = 300;
export const MAX_PAGE_SIMILARITY = 0.8;
export const MIN_INBOUND_LINKS = 2;
export const SHINGLE_SIZE = 5;

export const SEO_NEWPAGE_QUALITY_RULE_ID = 'newpage-quality-gate' as const;

export interface NewPageCluster {
  id: string;
  queries: string[];
  mainTerms: string[];
  impressions: number;
  bestPage: string;
  bestPosition: number;
}

export interface GapCluster extends NewPageCluster {
  reason: 'weak_position' | 'missing_coverage';
}

export interface IntentCheckResult {
  allowed: boolean;
  coveringPage?: string;
  detail?: string;
}

export interface NewPageDraftContent {
  pagePath: string;
  /** Absent when a layout or template code may supply the title and H1. */
  format?: 'html' | 'markdown';
  title: string;
  metaDescription: string;
  h1: string;
  bodyText: string;
  bodyWordCount: number;
  paragraphs: string[];
}

export interface NewPageQualityInput {
  draft: NewPageDraftContent;
  sitemapIncludesPage: boolean;
  inboundLinkCount: number;
  existingPages: NewPageDraftContent[];
}

export type RankingInputRow = Pick<
  SeoRankingRow,
  'page' | 'query' | 'date' | 'impressions' | 'position'
>;