export const SEO_RANKINGS_COLLECTION = 'seo_rankings' as const;
export const SEO_INDEX_STATE_COLLECTION = 'seo_index_state' as const;
export const SEO_PULL_STATE_COLLECTION = 'seo_pull_state' as const;

export const WEBMASTERS_SCOPE = 'https://www.googleapis.com/auth/webmasters';

export const SCROLL_ROW_LIMIT = 25_000;
export const FIRST_RUN_MONTHS = 16;
export const INCREMENTAL_OVERLAP_DAYS = 3;
export const DATA_LAG_DAYS = 3;
export const MAX_URL_INSPECTIONS_PER_DAY = 1_800;

export interface SeoRankingRow {
  page: string;
  query: string;
  date: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface SeoPullState {
  property?: string;
  /** When another property took the place of an earlier one. */
  propertyChangedAt?: string;
  dataThrough?: string;
  lastPullAt?: string;
  lastPullLocalDay?: string;
}

export interface SearchAnalyticsQueryRequest {
  siteUrl: string;
  startDate: string;
  endDate: string;
  startRow: number;
  rowLimit: number;
  /** Page, query and date when left out. */
  dimensions?: string[];
  searchType?: 'web' | 'image';
  /** Only results shown with this rich feature. */
  searchAppearance?: string;
}

export interface SearchAnalyticsRow {
  keys: string[];
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface SearchConsoleClient {
  listSites(): Promise<string[]>;
  querySearchAnalytics(
    request: SearchAnalyticsQueryRequest,
  ): Promise<SearchAnalyticsRow[]>;
  listSitemaps(siteUrl: string): Promise<unknown>;
  submitSitemap(siteUrl: string, feedpath: string): Promise<unknown>;
  inspectUrl(siteUrl: string, inspectionUrl: string): Promise<unknown>;
}