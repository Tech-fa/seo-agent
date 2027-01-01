import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runSeoCrawl } from '../src/agents/seo/crawl/crawler';
import { persistCrawlResult, loadCrawlFindings } from '../src/agents/seo/crawl/persist';
import { seoCrawlTools } from '../src/agents/seo/crawl/tools';
import type { PackToolContext } from '../src/core/sdk';
import { SqliteStore } from '../src/core/store/sqlite-store';
import { StoreService } from '../src/core/store/store.service';
jest.setTimeout(120_000);

const fastPoliteness = { requestsPerSecond: 500, concurrency: 8 };

import {
  createCrawlFixtureConfig,
  createFixtureFetch,
  sitemapEligiblePaths,
  startCrawlFixtureServer,
  buildDefaultCrawlFixturePages,
  type CrawlFixtureConfig,
} from './fixtures/crawl/fixture-server';

const EXPECTED_FINDING_CATEGORIES = {
  'duplicate-title': 2,
  'missing-description': 1,
  'broken-internal-link': 2,
  'redirect-chain': 1,
  'canonical-non-200': 1,
  'invalid-jsonld': 2,
} as const;

function countByCategory(
  findings: { category: string; state: string }[],
): Record<string, number> {
  const open = findings.filter((f) => f.state === 'open');
  const map: Record<string, number> = {};
  for (const f of open) {
    map[f.category] = (map[f.category] ?? 0) + 1;
  }
  return map;
}

function assertPageFactsComplete(
  pages: {
    status: number;
    redirectChain: string[];
    title: string | null;
    description: string | null;
    h1s: string[];
    headings: string[];
    internalLinks: unknown[];
    jsonLd: unknown[];
    canonical: string | null;
    metaRobots: string | null;
    xRobotsTag: string | null;
  }[],
): void {
  for (const page of pages) {
    expect(page.status).toBeGreaterThan(0);
    expect(Array.isArray(page.redirectChain)).toBe(true);
    expect(Array.isArray(page.h1s)).toBe(true);
    expect(Array.isArray(page.headings)).toBe(true);
    expect(Array.isArray(page.internalLinks)).toBe(true);
    expect(Array.isArray(page.jsonLd)).toBe(true);
    expect('canonical' in page).toBe(true);
    expect('metaRobots' in page).toBe(true);
    expect('xRobotsTag' in page).toBe(true);
    expect('title' in page).toBe(true);
    expect('description' in page).toBe(true);
  }
}

describe('SEO crawl integration (AC-1, AC-2, AC-3)', () => {
  it('crawls the fixture site with robots and sitemap rules (AC-1)', async () => {
    const config = createCrawlFixtureConfig();
    const server = await startCrawlFixtureServer(config);
    try {
      const fetch = createFixtureFetch();
      const result = await runSeoCrawl({
        domain: server.origin,
        deps: { fetch },
        politeness: fastPoliteness,
      });

      const eligible = sitemapEligiblePaths(config);
      expect(eligible).toHaveLength(30);
      const crawledPaths = new Set(
        result.pages.map((p) => new URL(p.url).pathname),
      );
      for (const path of eligible) {
        expect(crawledPaths.has(path)).toBe(true);
      }

      const fetchedNormalized = new Set(
        server.fetchedPaths.map((p) => (p.endsWith('/') ? p : `${p}/`)),
      );
      expect(fetchedNormalized.has('/private/secret/')).toBe(false);
      for (const path of eligible) {
        expect(fetchedNormalized.has(path)).toBe(true);
      }

      const visitCounts = new Map<string, number>();
      for (const p of server.fetchedPaths) {
        const key = p.endsWith('/') ? p : `${p}/`;
        visitCounts.set(key, (visitCounts.get(key) ?? 0) + 1);
      }
      for (const path of eligible) {
        expect(visitCounts.get(path)).toBe(1);
      }

      assertPageFactsComplete(result.pages);
    } finally {
      await server.close();
    }
  });

  it('computes only the planted findings (AC-2)', async () => {
    const config = createCrawlFixtureConfig();
    const server = await startCrawlFixtureServer(config);
    try {
      const fetch = createFixtureFetch();
      const result = await runSeoCrawl({
        domain: server.origin,
        deps: { fetch },
        politeness: fastPoliteness,
      });
      const open = result.findings.filter((f) => f.state === 'open');
      const counts = countByCategory(open);
      for (const [cat, expected] of Object.entries(EXPECTED_FINDING_CATEGORIES)) {
        expect(counts[cat] ?? 0).toBe(expected);
      }
      const totalExpected = Object.values(EXPECTED_FINDING_CATEGORIES).reduce(
        (a, b) => a + b,
        0,
      );
      expect(open).toHaveLength(totalExpected);
    } finally {
      await server.close();
    }
  });

  it('diffs crawls after fixes (AC-3)', async () => {
    const pagesV1 = buildDefaultCrawlFixturePages();
    const configV1: CrawlFixtureConfig = {
      pages: pagesV1,
      disallowPaths: ['/private'],
    };
    const server = await startCrawlFixtureServer(configV1);
    const dir = mkdtempSync(join(tmpdir(), 'crawl-int-'));
    const sqlite = new SqliteStore(join(dir, 'store.sqlite'));
    const store = new StoreService();
    store.attachForTests(sqlite);
    try {
      const fetchV1 = createFixtureFetch();
      const first = await runSeoCrawl({
        domain: server.origin,
        deps: { fetch: fetchV1 },
        politeness: fastPoliteness,
      });
      persistCrawlResult(store, first);

      const pagesV2 = pagesV1.map((p) => {
        if (p.path === '/link-broken-1/') {
          return { ...p, links: [{ href: '/page-01/', text: 'fixed' }] };
        }
        if (p.path === '/link-broken-2/') {
          return { ...p, links: [{ href: '/page-02/', text: 'fixed b' }] };
        }
        return p;
      });
      pagesV2.push({
        path: '/dup-c/',
        title: 'Duplicate title sample',
        description: 'Third duplicate title page',
      });

      await server.close();
      const server2 = await startCrawlFixtureServer({
        pages: pagesV2,
        disallowPaths: ['/private'],
      });
      const fetchV2 = createFixtureFetch();
      const previousFindings = loadCrawlFindings(store);
      const second = await runSeoCrawl({
        domain: server2.origin,
        deps: { fetch: fetchV2 },
        previousCrawlId: first.crawl.id,
        previousFindings,
        politeness: fastPoliteness,
      });

      expect(second.diff.resolvedFindings.length).toBeGreaterThanOrEqual(1);
      expect(
        second.diff.resolvedFindings.some((f) => f.category === 'broken-internal-link'),
      ).toBe(true);
      expect(second.diff.newFindings.length).toBeGreaterThanOrEqual(1);
      expect(
        second.diff.newFindings.some((f) => f.category === 'duplicate-title'),
      ).toBe(true);

      const open = second.findings.filter((f) => f.state === 'open');
      const canonical = open.find((f) => f.category === 'canonical-non-200');
      const broken = open.find((f) => f.category === 'broken-internal-link');
      expect(canonical?.recommendation).toBe(true);
      expect(broken).toBeUndefined();

      await server2.close();
    } finally {
      await server.close().catch(() => undefined);
    }
  });

  describe('findings of other checks', () => {
    const pages = [
      { path: '/', title: 'Home', description: 'Home', links: [{ href: '/gone/', text: 'Gone' }] },
    ];
    const finding = (category: string, state = 'open') => ({
      id: `id-${category}`,
      crawlId: 'other-check',
      category,
      severity: 'medium',
      url: 'https://www.example.com/',
      evidence: { from: 'other check' },
      state,
      recommendation: true,
      fingerprint: `${category}|x`,
      firstSeenCrawlId: 'first-check',
      lastSeenCrawlId: 'other-check',
    });
    let store: StoreService;
    let server: Awaited<ReturnType<typeof startCrawlFixtureServer>>;

    const call = (name: string) =>
      seoCrawlTools.find((tool) => tool.name === name)!.handler(
        { store, profile: { domain: { value: server.origin } } } as unknown as PackToolContext,
        {},
      );

    beforeEach(async () => {
      store = new StoreService();
      store.attachForTests(new SqliteStore(':memory:'));
      server = await startCrawlFixtureServer({ pages });
    });
    afterEach(() => server.close());

    it.each([
      ['cwv-lcp', 'open'],
      ['mobile-tiny-text', 'open'],
      ['index-exclude', 'open'],
      ['index-exclude', 'accepted'],
      ['cwv-lcp', 'fixed'],
    ])('leaves a %s finding that is %s exactly as it was', async (category, state) => {
      const before = store.put('seo_findings', finding(category, state));

      const result = await call('crawl_run');

      expect(store.get('seo_findings', before.id)).toEqual(before);
      expect(result).toMatchObject({ newFindings: 1, resolvedFindings: 0 });
    });

    it.each([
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
    ])('still marks a %s finding that is gone as fixed', async (category) => {
      store.put('seo_findings', finding('cwv-lcp'));
      store.put('seo_findings', finding(category));

      const result = await call('crawl_run');

      expect(result).toMatchObject({ resolvedFindings: 1 });
      expect(store.get('seo_findings', `id-${category}`)).toMatchObject({
        state: 'fixed',
        firstSeenCrawlId: 'first-check',
      });
      expect(store.get('seo_findings', 'id-cwv-lcp')).toMatchObject({ state: 'open' });
    });

    it('shows only crawl findings in the crawl summary', async () => {
      store.put('seo_findings', finding('index-exclude'));
      store.put('seo_findings', finding('cwv-lcp', 'fixed'));
      store.put('seo_findings', finding('invalid-jsonld'));
      await call('crawl_run');

      expect(await call('crawl_diff')).toMatchObject({
        open: 1,
        resolved: 1,
        findings: [{ category: 'broken-internal-link' }],
      });
    });

    it('keeps one record of a crawl finding that is still there', async () => {
      await call('crawl_run');
      const [first] = store.find('seo_findings', {});

      const result = await call('crawl_run');

      const rows = store.find('seo_findings', {});
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ id: first!.id, state: 'open', firstSeenCrawlId: first!.firstSeenCrawlId });
      expect(result).toMatchObject({ newFindings: 0, resolvedFindings: 0 });
    });
  });
});
