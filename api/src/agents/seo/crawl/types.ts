import type { PageBusinessDetails } from '../local-business/page-details';
import type { LeadActionFact, LEAD_TRACKING_FINDING_CATEGORY } from '../lead-tracking/types';
import type { AiCrawlerAccess } from './ai-crawlers';
import type { HostStatus } from './wrong-domain';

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

/** What a crawl checks. It settles only these; other checks own the rest. */
export const CRAWL_FINDING_CATEGORIES = [
  'duplicate-title',
  'missing-description',
  'broken-internal-link',
  'redirect-chain',
  'canonical-non-200',
  'invalid-jsonld',
  'robots',
  'wrong-domain',
  'www-redirect',
  'recommended-business-details',
  'business-details-mismatch',
  'google-business-profile-link',
  'self-serving-reviews',
] as const;

export type CrawlFindingCategory = (typeof CRAWL_FINDING_CATEGORIES)[number];

export type FindingCategory =
  | CrawlFindingCategory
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

export type AddressPlace =
  | 'canonical'
  | 'og:url'
  | 'og:image'
  | 'twitter:url'
  | 'twitter:image'
  | 'JSON-LD @id'
  | 'JSON-LD url'
  | 'JSON-LD image'
  | 'JSON-LD logo'
  | 'sitemap'
  | 'robots.txt';

/**
 * Whose address it should be: the site's own, that of an organization that may
 * be the site's, or one that normally is on another host, such as an image.
 */
export type AddressOwner = 'site' | 'business' | 'other';

export interface PageAddress {
  place: AddressPlace;
  url: string;
  owner: AddressOwner;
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
  /** Open Graph, Twitter and JSON-LD addresses. */
  addresses?: PageAddress[];
  /** Contact details and profile links the page shows, when it shows any. */
  business?: PageBusinessDetails;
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
  /** When true, all or part of the fix is for the owner: the guard forbids it, or only the owner knows the answer. */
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
  /** Whether a host exists in DNS. Without it no host is reported as missing. */
  resolveHost?: (hostname: string) => Promise<HostStatus>;
}

export interface CrawlResult {
  crawl: SeoCrawlRecord;
  pages: PageFacts[];
  findings: SeoFindingDocument[];
  aiCrawlers: AiCrawlerAccess[];
  diff: FindingDiffResult;
}

export interface FindingDiffResult {
  newFindings: SeoFindingDocument[];
  resolvedFindings: SeoFindingDocument[];
}