import type { PageFacts } from '../crawl/types';
import { buildCoverageReport } from './coverage-report';

const BASE = 'https://www.example.com';

function page(url: string, overrides: Partial<PageFacts> = {}): PageFacts {
  return {
    url,
    finalUrl: url,
    status: 200,
    redirectChain: [url],
    canonical: null,
    metaRobots: null,
    xRobotsTag: null,
    title: 'Real page',
    description: 'desc',
    h1s: ['Heading'],
    headings: ['Heading'],
    internalLinks: [],
    jsonLd: [],
    fetchedAt: '2026-12-16T00:00:00.000Z',
    renderedInChrome: false,
    ...overrides,
  };
}

describe('coverage report (AC-1)', () => {
  const fixtures = {
    sitemapNotIndexed: `${BASE}/sitemap-missing`,
    indexedNotInSitemap: `${BASE}/indexed-only`,
    orphan: `${BASE}/orphan-page`,
    soft404Crawl: `${BASE}/thin-404`,
    soft404Google: `${BASE}/google-soft`,
    paramA: `${BASE}/topic?ref=a`,
    paramB: `${BASE}/topic?ref=b`,
  };

  const sitemapUrls = [
    fixtures.sitemapNotIndexed,
    fixtures.paramA,
    fixtures.paramB,
    fixtures.soft404Google,
  ];

  const crawlPages: PageFacts[] = [
    page(fixtures.sitemapNotIndexed),
    page(fixtures.indexedNotInSitemap),
    page(fixtures.orphan),
    page(fixtures.soft404Crawl, {
      title: '404 Not Found',
      h1s: ['Not found'],
    }),
    page(fixtures.soft404Google),
    page(fixtures.paramA),
    page(fixtures.paramB),
  ];

  const inspections = [
    {
      url: fixtures.sitemapNotIndexed,
      inspectedAt: '2026-12-15T12:00:00.000Z',
      inspection: {
        inspectionResult: {
          indexStatusResult: {
            verdict: 'FAIL',
            coverageState: 'Discovered - not indexed',
          },
        },
      },
    },
    {
      url: fixtures.indexedNotInSitemap,
      inspectedAt: '2026-12-15T12:00:00.000Z',
      inspection: {
        inspectionResult: {
          indexStatusResult: {
            verdict: 'PASS',
            coverageState: 'Submitted and indexed',
          },
        },
      },
    },
    {
      url: fixtures.soft404Google,
      inspectedAt: '2026-12-15T12:00:00.000Z',
      inspection: {
        inspectionResult: {
          indexStatusResult: {
            verdict: 'FAIL',
            coverageState: 'Soft 404',
            pageFetchState: 'SOFT_404',
          },
        },
      },
    },
  ];

  const report = buildCoverageReport({
    instanceId: 'inst',
    workspaceId: 'ws',
    generatedAt: '2026-12-16T00:00:00.000Z',
    sitemapUrls,
    crawlPages,
    inspections,
  });

  const byUrl = (entries: { url: string }[]) => new Set(entries.map((e) => e.url));

  it('places every fixture URL in the expected category with evidence', () => {
    expect(byUrl(report.sitemapNotIndexed).has(fixtures.sitemapNotIndexed)).toBe(
      true,
    );
    expect(
      report.sitemapNotIndexed.find((e) => e.url === fixtures.sitemapNotIndexed)
        ?.evidence.coverageState,
    ).toBe('Discovered - not indexed');

    expect(byUrl(report.indexedNotInSitemap).has(fixtures.indexedNotInSitemap)).toBe(
      true,
    );
    expect(
      report.indexedNotInSitemap[0]?.evidence.coverageState,
    ).toBe('Submitted and indexed');

    expect(byUrl(report.orphans).has(fixtures.orphan)).toBe(true);
    expect(report.orphans[0]?.evidence.discoveredVia).toBe('internal_links');

    const softUrls = byUrl(report.soft404s);
    expect(softUrls.has(fixtures.soft404Crawl)).toBe(true);
    expect(softUrls.has(fixtures.soft404Google)).toBe(true);
    expect(
      report.soft404s.find((e) => e.url === fixtures.soft404Google)?.evidence.source,
    ).toBe('google_inspection');

    const dupe = report.parameterDuplicates.find(
      (g) => g.pathname === `${BASE}/topic`,
    );
    expect(dupe?.urls).toEqual(
      expect.arrayContaining([fixtures.paramA, fixtures.paramB]),
    );
    expect(dupe?.evidence.reason).toBe('parameter_variants');
  });

  it('classifies 100% of fixture URLs into categories', () => {
    const classified = new Set<string>([
      ...report.sitemapNotIndexed.map((e) => e.url),
      ...report.indexedNotInSitemap.map((e) => e.url),
      ...report.orphans.map((e) => e.url),
      ...report.soft404s.map((e) => e.url),
      ...(report.parameterDuplicates.flatMap((g) => g.urls) as string[]),
    ]);
    const expected = [
      fixtures.sitemapNotIndexed,
      fixtures.indexedNotInSitemap,
      fixtures.orphan,
      fixtures.soft404Crawl,
      fixtures.soft404Google,
      fixtures.paramA,
      fixtures.paramB,
    ];
    for (const url of expected) {
      expect(classified.has(url)).toBe(true);
    }
    expect(classified.size).toBe(expected.length);
  });
});