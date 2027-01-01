import { ulid } from 'ulid';
import { aiCrawlerFindings, checkAiCrawlers } from './ai-crawlers';
import { isUrlAllowed, parseRobotsTxt } from './robots';
import { collectSitemapEntries } from './sitemap';
import { normalizeUrl, parseHtmlPage, isInternalUrl, toSiteUrl } from './parse-html';
import { mapWithConcurrency, createRateLimiter } from './rate-limit';
import {
  buildStatusMap,
  computeFindings,
  diffFindings,
  dedupeFindings,
  makeFinding,
} from './findings';
import {
  checkWwwRedirect,
  findSiteOrigin,
  groupForeignAddresses,
  isSameDomain,
  otherDomainFinding,
  profileDomainFinding,
  readAcceptedHosts,
  wrongDomainFindings,
  type DomainFinding,
  type HomeAnswer,
  type HostStatus,
  type SitemapEntry,
} from './wrong-domain';
import type {
  CrawlDeps,
  CrawlResult,
  FetchResponse,
  PageFacts,
  SeoFindingDocument,
} from './types';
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
  previousFindings?: SeoFindingDocument[];
  /** Hosts the owner allows the site to name as its own. */
  acceptedHosts?: unknown;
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

const MAX_HOST_LOOKUPS = 200;

/** Compares every address the site gives for itself with its own domain. */
async function checkDomain(params: {
  profile: URL;
  site: URL;
  home: HomeAnswer | null;
  pages: PageFacts[];
  sitemapEntries: SitemapEntry[];
  robotsSitemaps: string[];
  acceptedHosts: Set<string>;
  fetch: CrawlDeps['fetch'];
  resolveHost: CrawlDeps['resolveHost'];
}): Promise<DomainFinding[]> {
  const { profile, site, home, acceptedHosts, resolveHost } = params;
  const groups = groupForeignAddresses(params);

  // When not even the site's own host is found, DNS is what fails.
  const canLookUp = (await resolveHost?.(site.hostname)) === 'ok';
  const statusOf = async (hostname: string): Promise<HostStatus> =>
    canLookUp && resolveHost ? resolveHost(hostname) : 'unknown';
  const hostnames = [...groups]
    .filter((group) => group.problem !== 'not public')
    .sort((a, b) => Number(b.own.length > 0) - Number(a.own.length > 0))
    .slice(0, MAX_HOST_LOOKUPS)
    .map((group) => group.hostname);
  const statuses = new Map<string, HostStatus>();
  await mapWithConcurrency(hostnames, 8, async (hostname) => {
    statuses.set(hostname, await statusOf(hostname));
  });

  // Without a home page to compare with, the chosen form is not known.
  const redirects = home?.status === 200
    ? await checkWwwRedirect({ site, acceptedHosts, fetch: params.fetch, statusOf })
    : [];
  return [
    ...profileDomainFinding(profile, home, acceptedHosts),
    ...wrongDomainFindings(site, groups, (hostname) => statuses.get(hostname) ?? 'unknown'),
    ...redirects,
  ];
}

/** Compares the findings with those of the previous crawl. */
function finishCrawl(params: {
  crawlId: string;
  startedAt: string;
  origin: URL;
  pages: PageFacts[];
  findings: SeoFindingDocument[];
  aiCrawlers: CrawlResult['aiCrawlers'];
  previousCrawlId: string | null;
  previousFindings: SeoFindingDocument[];
}): CrawlResult {
  const { crawlId, startedAt, origin, pages, aiCrawlers } = params;
  const { merged, newFindings, resolvedFindings } = diffFindings({
    previous: params.previousFindings,
    current: dedupeFindings(params.findings),
  });
  return {
    crawl: {
      id: crawlId,
      domain: origin.hostname,
      baseUrl: origin.origin,
      startedAt,
      finishedAt: new Date().toISOString(),
      urlCount: pages.length,
      previousCrawlId: params.previousCrawlId,
    },
    pages,
    findings: merged,
    aiCrawlers,
    diff: { newFindings, resolvedFindings },
  };
}

export async function runSeoCrawl(params: RunCrawlParams): Promise<CrawlResult> {
  const baseUrl = normalizeDomain(params.domain);
  const profile = new URL(baseUrl);
  const previousCrawlId = params.previousCrawlId ?? null;
  const previousFindings = params.previousFindings ?? [];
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

  let robotsRes = await fetchOne(`${profile.origin}/robots.txt`);
  let robots = parseRobotsTxt(robotsRes.body, UA);

  // Where the home page leads decides which host is crawled.
  const homeUrl = profile.href;
  const homeRes = isUrlAllowed(robots, profile) ? await fetchOne(homeUrl) : null;
  const reached = new URL(homeRes?.finalUrl ?? homeUrl);
  reached.hash = '';
  if (!isSameDomain(profile, reached)) {
    return finishCrawl({
      crawlId,
      startedAt,
      origin: profile,
      pages: [],
      findings: [
        // Nothing was checked, so what was open is not known to be solved.
        ...previousFindings.filter(({ state }) => state === 'open'),
        makeFinding({ crawlId, ...otherDomainFinding(profile, reached) }),
      ],
      aiCrawlers: checkAiCrawlers({
        otherHost: reached.hostname,
        robots: robotsRes,
        urls: [],
        checkedAt: startedAt,
      }),
      previousCrawlId,
      previousFindings,
    });
  }
  const origin = new URL(reached.origin);
  const redirectingHost = profile.hostname;
  if (origin.origin !== profile.origin) {
    robotsRes = await fetchOne(`${origin.origin}/robots.txt`);
    robots = parseRobotsTxt(robotsRes.body, UA);
  }

  const fetchText = async (url: string): Promise<string> => {
    try {
      const res = await fetchOne(url);
      return res.body;
    } catch {
      // robots.txt can name a sitemap on a host that does not exist.
      return '';
    }
  };

  const robotsSitemaps = robots.sitemaps.flatMap((address) =>
    URL.canParse(address, origin) ? [new URL(address, origin).href] : [],
  );
  let sitemapEntries = await collectSitemapEntries(fetchText, robotsSitemaps);
  const ownSitemap = `${origin.origin}/sitemap.xml`;
  if (sitemapEntries.length === 0) {
    sitemapEntries = await collectSitemapEntries(fetchText, [ownSitemap]);
  }
  const sitemapUrls = sitemapEntries.filter((entry) => entry.isPage).map(({ url }) => url);

  const queue: string[] = [];
  const queued = new Set<string>();
  const visited = new Set<string>();
  const pages: PageFacts[] = [];
  /** Also the addresses this crawl may not read, because another crawler may. */
  const known = new Set<string>();

  const enqueue = (url: string): void => {
    const address = normalizeUrl(url, origin);
    const normalized = address && toSiteUrl(address, origin.hostname, redirectingHost);
    if (!normalized) {
      return;
    }
    if (known.size < CRAWL_MAX_URLS) {
      known.add(normalized);
    }
    if (queued.has(normalized) || visited.has(normalized)) {
      return;
    }
    if (queued.size + visited.size >= CRAWL_MAX_URLS) {
      return;
    }
    const u = new URL(normalized);
    if (!isUrlAllowed(robots, u)) {
      return;
    }
    queued.add(normalized);
    queue.push(normalized);
  };

  const readPage = async (url: string, res: FetchResponse): Promise<PageFacts> => {
    let html = res.body;

    let titleProbe = parseHtmlPage({
      url,
      finalUrl: res.finalUrl,
      status: res.status,
      redirectChain: res.redirectChain,
      headers: res.headers,
      html,
      originHost: origin.hostname,
      redirectingHost,
      fetchedAt: new Date().toISOString(),
      renderedInChrome: false,
    });

    if (!titleProbe.title && params.deps.renderInChrome) {
      html = await params.deps.renderInChrome(res.finalUrl);
      titleProbe = parseHtmlPage({
        url,
        finalUrl: res.finalUrl,
        status: res.status,
        redirectChain: res.redirectChain,
        headers: res.headers,
        html,
        originHost: origin.hostname,
        redirectingHost,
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

  // Already read, also when a link or the sitemap names the address it leads to.
  visited.add(homeUrl).add(reached.href);
  enqueue(reached.href);
  for (const url of sitemapUrls) {
    enqueue(url);
  }
  // The robots.txt of the host it leads to can forbid it after all.
  if (homeRes && isUrlAllowed(robots, reached)) {
    pages.push(await readPage(homeUrl, homeRes));
  }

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
    const batchPages = await mapWithConcurrency(batch, concurrency, async (url) =>
      readPage(url, await fetchOne(url)),
    );
    pages.push(...batchPages);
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

  const aiCrawlers = checkAiCrawlers({
    robots: robotsRes,
    urls: [...known],
    checkedAt: startedAt,
  });
  const domainFindings = await checkDomain({
    profile,
    site: findSiteOrigin(profile, reached),
    home: homeRes,
    pages,
    sitemapEntries,
    robotsSitemaps,
    acceptedHosts: readAcceptedHosts(params.acceptedHosts),
    fetch: fetchOne,
    resolveHost: params.deps.resolveHost,
  });
  const findings = [
    ...computeFindings({ crawlId, pages, statusByUrl, unreadable }),
    ...aiCrawlerFindings({
      crawlId,
      origin: origin.origin,
      access: aiCrawlers,
      previous: previousFindings,
    }),
    ...domainFindings.map((finding) => makeFinding({ crawlId, ...finding })),
  ];
  return finishCrawl({
    crawlId,
    startedAt,
    origin,
    pages,
    findings,
    aiCrawlers,
    previousCrawlId,
    previousFindings,
  });
}

export function assertUserAgent(headers: Record<string, string>): boolean {
  const ua =
    headers['user-agent'] ??
    headers['User-Agent'] ??
    '';
  return ua.includes('AgentPlatform-SEO-Crawler');
}