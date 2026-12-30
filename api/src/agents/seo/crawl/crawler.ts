import { ulid } from 'ulid';
import { aiCrawlerFindings, checkAiCrawlers } from './ai-crawlers';
import { isUrlAllowed, parseRobotsTxt } from './robots';
import { collectSitemapUrls } from './sitemap';
import { normalizeUrl, parseHtmlPage, isInternalUrl } from './parse-html';
import { mapWithConcurrency, createRateLimiter } from './rate-limit';
import {
  buildStatusMap,
  computeFindings,
  diffFindings,
  dedupeFindings,
} from './findings';
import type { CrawlDeps, CrawlResult, FetchResponse, PageFacts } from './types';
import {
  CRAWL_CONCURRENCY,
  CRAWL_MAX_URLS,
  CRAWL_REQUESTS_PER_SECOND,
  SEO_CRAWL_USER_AGENT as UA,
} from './types';

export interface RunCrawlParams {
  domain: string;
  deps: CrawlDeps;
  previousCrawlId?: string | null;
  previousFindings?: import('./types').SeoFindingDocument[];
  /** Overrides for integration tests; production uses spec defaults. */
  politeness?: { requestsPerSecond?: number; concurrency?: number };
}

function normalizeDomain(domain: string): string {
  const trimmed = domain.replace(/\/+$/, '');
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

export async function runSeoCrawl(params: RunCrawlParams): Promise<CrawlResult> {
  const baseUrl = normalizeDomain(params.domain);
  const origin = new URL(baseUrl);
  const startedAt = new Date().toISOString();
  const crawlId = ulid();
  const limiter = createRateLimiter(
    params.politeness?.requestsPerSecond ?? CRAWL_REQUESTS_PER_SECOND,
  );
  const concurrency =
    params.politeness?.concurrency ?? CRAWL_CONCURRENCY;

  const fetchOne = async (url: string): Promise<FetchResponse> => {
    await limiter.wait();
    return params.deps.fetch(url);
  };

  const robotsRes = await fetchOne(`${origin.origin}/robots.txt`);
  const robots = parseRobotsTxt(robotsRes.body, UA);

  const fetchText = async (url: string): Promise<string> => {
    const res = await fetchOne(url);
    return res.body;
  };

  const sitemapSeeds =
    robots.sitemaps.length > 0
      ? robots.sitemaps
      : [`${origin.origin}/sitemap.xml`];
  const sitemapUrls = await collectSitemapUrls(fetchText, sitemapSeeds);

  const queue: string[] = [];
  const queued = new Set<string>();
  const visited = new Set<string>();
  const pages: PageFacts[] = [];
  /** Also the addresses this crawl may not read, because another crawler may. */
  const known = new Set<string>();

  const enqueue = (url: string): void => {
    const normalized = normalizeUrl(url, origin);
    if (!normalized) {
      return;
    }
    if (known.size < CRAWL_MAX_URLS && isInternalUrl(normalized, origin.hostname)) {
      known.add(normalized);
    }
    if (queued.has(normalized) || visited.has(normalized)) {
      return;
    }
    if (queued.size + visited.size >= CRAWL_MAX_URLS) {
      return;
    }
    if (!isInternalUrl(normalized, origin.hostname)) {
      return;
    }
    const u = new URL(normalized);
    if (!isUrlAllowed(robots, u)) {
      return;
    }
    queued.add(normalized);
    queue.push(normalized);
  };

  enqueue(baseUrl);
  for (const url of sitemapUrls) {
    enqueue(url);
  }

  const crawlPage = async (url: string): Promise<PageFacts | null> => {
    const u = new URL(url);
    if (!isUrlAllowed(robots, u)) {
      return null;
    }

    const res = await fetchOne(url);
    let html = res.body;
    let renderedInChrome = false;

    let titleProbe = parseHtmlPage({
      url,
      finalUrl: res.finalUrl,
      status: res.status,
      redirectChain: res.redirectChain,
      headers: res.headers,
      html,
      originHost: origin.hostname,
      fetchedAt: new Date().toISOString(),
      renderedInChrome: false,
    });

    if (!titleProbe.title && params.deps.renderInChrome) {
      html = await params.deps.renderInChrome(res.finalUrl);
      renderedInChrome = true;
      titleProbe = parseHtmlPage({
        url,
        finalUrl: res.finalUrl,
        status: res.status,
        redirectChain: res.redirectChain,
        headers: res.headers,
        html,
        originHost: origin.hostname,
        fetchedAt: new Date().toISOString(),
        renderedInChrome: true,
      });
    }

    const page = titleProbe;
    for (const link of page.internalLinks) {
      enqueue(link.href);
    }
    return page;
  };

  while (queue.length > 0 && visited.size < CRAWL_MAX_URLS) {
    const batch: string[] = [];
    while (queue.length > 0 && batch.length < concurrency) {
      const next = queue.shift();
      if (next && !visited.has(next)) {
        visited.add(next);
        batch.push(next);
      }
    }
    if (batch.length === 0) {
      break;
    }
    const batchPages = await mapWithConcurrency(batch, concurrency, crawlPage);
    for (const p of batchPages) {
      if (p) {
        pages.push(p);
      }
    }
  }

  const statusByUrl = buildStatusMap(pages);
  const linkTargets = new Set<string>();
  for (const page of pages) {
    for (const link of page.internalLinks) {
      if (!statusByUrl.has(link.href)) {
        linkTargets.add(link.href);
      }
    }
    if (page.canonical && !statusByUrl.has(page.canonical)) {
      linkTargets.add(page.canonical);
    }
  }

  const unreadable = new Set<string>();
  for (const target of linkTargets) {
    if (!isInternalUrl(target, origin.hostname)) {
      continue;
    }
    if (!isUrlAllowed(robots, new URL(target))) {
      unreadable.add(target);
      continue;
    }
    const res = await fetchOne(target);
    statusByUrl.set(res.finalUrl, res.status);
    statusByUrl.set(target, res.status);
  }

  const home = pages.find(({ url }) => url === normalizeUrl(baseUrl, origin));
  const homeHost = home ? new URL(home.finalUrl).hostname : origin.hostname;
  const aiCrawlers = checkAiCrawlers({
    otherHost: homeHost === origin.hostname ? null : homeHost,
    robots: robotsRes,
    urls: [...known],
    checkedAt: startedAt,
  });
  const rawFindings = [
    ...computeFindings({ crawlId, pages, statusByUrl, unreadable }),
    ...aiCrawlerFindings({
      crawlId,
      origin: origin.origin,
      access: aiCrawlers,
      previous: params.previousFindings ?? [],
    }),
  ];
  const currentFindings = dedupeFindings(rawFindings);
  const { merged, newFindings, resolvedFindings } = diffFindings({
    previous: params.previousFindings ?? [],
    current: currentFindings,
  });

  const finishedAt = new Date().toISOString();
  return {
    crawl: {
      id: crawlId,
      domain: origin.hostname,
      baseUrl: origin.origin,
      startedAt,
      finishedAt,
      urlCount: pages.length,
      previousCrawlId: params.previousCrawlId ?? null,
    },
    pages,
    findings: merged,
    aiCrawlers,
    diff: {
      newFindings,
      resolvedFindings,
    },
  };
}

export function assertUserAgent(headers: Record<string, string>): boolean {
  const ua =
    headers['user-agent'] ??
    headers['User-Agent'] ??
    '';
  return ua.includes('AgentPlatform-SEO-Crawler');
}