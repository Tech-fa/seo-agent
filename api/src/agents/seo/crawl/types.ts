import type { LeadActionFact, LEAD_TRACKING_FINDING_CATEGORY } from '../lead-tracking/types';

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
  | typeof LEAD_TRACKING_FINDING_CATEGORY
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
  /** Missing on pages stored before the crawl looked for lead actions. */
  leadActions?: LeadActionFact[];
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
  /** When true, the agent must not auto-fix; category maps to guard-forbidden areas. */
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