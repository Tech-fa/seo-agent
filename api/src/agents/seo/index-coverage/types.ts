export const SEO_INDEX_COVERAGE_COLLECTION = 'seo_index_coverage' as const;
export const SEO_INDEX_DECISIONS_COLLECTION = 'seo_index_decisions' as const;
export const SEO_INDEX_FOLLOWUPS_COLLECTION = 'seo_index_followups' as const;
export const SEO_SITEMAP_TRACKING_COLLECTION = 'seo_sitemap_tracking' as const;

export type IndexDecision = 'index' | 'exclude';

export interface CoverageEvidence {
  [key: string]: unknown;
}

export interface CoverageUrlEntry {
  url: string;
  evidence: CoverageEvidence;
}

export interface ParameterDuplicateGroup {
  pathname: string;
  urls: string[];
  evidence: CoverageEvidence;
}

export interface IndexCoverageReport {
  id: string;
  instanceId: string;
  workspaceId: string;
  generatedAt: string;
  sitemapUrls: string[];
  sitemapNotIndexed: CoverageUrlEntry[];
  indexedNotInSitemap: CoverageUrlEntry[];
  orphans: CoverageUrlEntry[];
  soft404s: CoverageUrlEntry[];
  parameterDuplicates: ParameterDuplicateGroup[];
  inspectionsRotated: number;
}

export interface IndexDecisionDocument {
  id: string;
  instanceId: string;
  workspaceId: string;
  url: string;
  decision: IndexDecision;
  reason: string;
  decidedAt: string;
}

export interface SitemapTrackingDocument {
  id: string;
  instanceId: string;
  workspaceId: string;
  feedpath: string;
  contentHash: string;
  lastSubmittedAt?: string;
  lastSubmittedHash?: string;
  lastReadAt?: string;
  lastReadHasErrors?: boolean;
}

export interface IndexFollowupDocument {
  id: string;
  instanceId: string;
  workspaceId: string;
  url: string;
  requestedAt: string;
  lastInspectedAt?: string;
  inspectDays: number;
  completedAt?: string;
  outcome?: 'indexed' | 'timeout' | 'cancelled';
}

export const INDEX_REQUEST_BUDGET_LIMIT = 10;
export const INDEX_FOLLOWUP_MAX_DAYS = 7;
export const SITEMAP_ERROR_RESUBMIT_DAYS = 7;