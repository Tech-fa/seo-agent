import type { PageBusinessDetails } from '../local-business/page-details';

export const SEO_CRAWL_USER_AGENT = 'AgentPlatform-SEO-Crawler/1.0';

export const CRAWL_MAX_URLS = 5000;
export const CRAWL_CONCURRENCY = 4;
export const CRAWL_REQUESTS_PER_SECOND = 5;

export type FindingState = 'open' | 'fixed' | 'accepted';

export type FindingSeverity = 'high' | 'medium' | 'low';

/** Categories the guard forbids the agent from fixing — surfaced as recommendations (D2). */
export type RecommendationCategory =
  | 'canonical'
  | 'redirect'
  | 'noindex'
  | 'robots'
  | 'status-code';

export type FindingCategory =
  | 'duplicate-title'
  | 'missing-description'
  | 'broken-internal-link'
  | 'redirect-chain'
  | 'canonical-non-200'
  | 'invalid-jsonld'
  | 'index-exclude'
  | 'mobile-horizontal-overflow'
  | 'mobile-tiny-text'
  | 'cwv-lcp'
  | 'cwv-inp'
  | 'cwv-cls'
  | 'recommended-business-details'
  | 'business-details-mismatch'
  | 'google-business-profile-link'
  | 'self-serving-reviews'
  | RecommendationCategory;

export interface InternalLinkFact {
  href: string;
  anchor: string;
}

export interface JsonLdBlock {
  raw: string;
  parsed?: unknown;
  parseError?: string;
}

export interface PageFacts {
  url: string;
  finalUrl: string;
  status: number;
  redirectChain: string[];
  canonical: string | null;
  metaRobots: string | null;
  xRobotsTag: string | null;
  title: string | null;
  description: string | null;
  h1s: string[];
  headings: string[];
  internalLinks: InternalLinkFact[];
  jsonLd: JsonLdBlock[];
  /** Contact details and profile links the page shows, when it shows any. */
  business?: PageBusinessDetails;
  fetchedAt: string;
  renderedInChrome: boolean;
}

export interface SeoCrawlRecord {
  id: string;
  domain: string;
  baseUrl: string;
  startedAt: string;
  finishedAt: string;
  urlCount: number;
  previousCrawlId?: string | null;
}

export interface SeoPageDocument extends PageFacts {
  crawlId: string;
}

export interface SeoFindingEvidence {
  [key: string]: unknown;
}

export interface SeoFindingDocument {
  id: string;
  crawlId: string;
  category: FindingCategory;
  severity: FindingSeverity;
  url: string;
  evidence: SeoFindingEvidence;
  state: FindingState;
  /** Advice for the owner. The agent does not act on it unless a task says how. */
  recommendation: boolean;
  fingerprint: string;
  firstSeenCrawlId: string;
  lastSeenCrawlId: string;
  resolvedAt?: string | null;
}

export interface FetchResponse {
  url: string;
  finalUrl: string;
  status: number;
  headers: Record<string, string>;
  body: string;
  redirectChain: string[];
}

export interface CrawlDeps {
  fetch: (url: string) => Promise<FetchResponse>;
  renderInChrome?: (url: string) => Promise<string>;
}

export interface CrawlResult {
  crawl: SeoCrawlRecord;
  pages: PageFacts[];
  findings: SeoFindingDocument[];
  diff: FindingDiffResult;
}

export interface FindingDiffResult {
  newFindings: SeoFindingDocument[];
  resolvedFindings: SeoFindingDocument[];
}