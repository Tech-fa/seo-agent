import { diffFindings, computeFindings, dedupeFindings } from './findings';
import type { PageFacts, SeoFindingDocument } from './types';

describe('findings diff (AC-3)', () => {
  it('marks missing fingerprints as resolved and surfaces new findings', () => {
    const prev: SeoFindingDocument[] = [
      {
        id: 'broken-internal-link|https://x/a|/gone',
        crawlId: 'c1',
        category: 'broken-internal-link',
        severity: 'high',
        url: 'https://x/a',
        evidence: {},
        state: 'open',
        recommendation: false,
        fingerprint: 'broken-internal-link|https://x/a|/gone',
        firstSeenCrawlId: 'c1',
        lastSeenCrawlId: 'c1',
      },
      {
        id: 'canonical-non-200|https://x/c|/404',
        crawlId: 'c1',
        category: 'canonical-non-200',
        severity: 'high',
        url: 'https://x/c',
        evidence: {},
        state: 'open',
        recommendation: true,
        fingerprint: 'canonical-non-200|https://x/c|/404',
        firstSeenCrawlId: 'c1',
        lastSeenCrawlId: 'c1',
      },
    ];

    const current: SeoFindingDocument[] = [
      {
        id: 'canonical-non-200|https://x/c|/404',
        crawlId: 'c2',
        category: 'canonical-non-200',
        severity: 'high',
        url: 'https://x/c',
        evidence: {},
        state: 'open',
        recommendation: true,
        fingerprint: 'canonical-non-200|https://x/c|/404',
        firstSeenCrawlId: 'c2',
        lastSeenCrawlId: 'c2',
      },
      {
        id: 'duplicate-title|https://x/d|Dup',
        crawlId: 'c2',
        category: 'duplicate-title',
        severity: 'medium',
        url: 'https://x/d',
        evidence: {},
        state: 'open',
        recommendation: false,
        fingerprint: 'duplicate-title|https://x/d|Dup',
        firstSeenCrawlId: 'c2',
        lastSeenCrawlId: 'c2',
      },
    ];

    const { newFindings, resolvedFindings } = diffFindings({ previous: prev, current });
    expect(resolvedFindings).toHaveLength(1);
    expect(resolvedFindings[0]?.category).toBe('broken-internal-link');
    expect(newFindings).toHaveLength(1);
    expect(newFindings[0]?.category).toBe('duplicate-title');
    expect(current[0]?.recommendation).toBe(true);
    expect(resolvedFindings[0]?.recommendation).toBe(false);
  });
});

describe('computeFindings recommendation flags', () => {
  it('flags redirect and canonical categories as recommendations', () => {
    const pages: PageFacts[] = [
      {
        url: 'https://x/r',
        finalUrl: 'https://x/r',
        status: 200,
        redirectChain: ['https://x/r', 'https://x/a', 'https://x/b', 'https://x/c'],
        canonical: 'https://x/missing',
        metaRobots: null,
        xRobotsTag: null,
        title: 'T',
        description: 'D',
        h1s: [],
        headings: [],
        internalLinks: [],
        jsonLd: [],
        fetchedAt: new Date().toISOString(),
        renderedInChrome: false,
      },
    ];
    const status = new Map<string, number>([['https://x/r', 200], ['https://x/missing', 404]]);
    const findings = computeFindings({ crawlId: 'c', pages, statusByUrl: status, unreadable: new Set() });
    const redirect = findings.find((f) => f.category === 'redirect-chain');
    const canonical = findings.find((f) => f.category === 'canonical-non-200');
    expect(redirect?.recommendation).toBe(true);
    expect(canonical?.recommendation).toBe(true);
    expect(dedupeFindings(findings)).toHaveLength(findings.length);
  });
});

describe('canonical-non-200', () => {
  const categories = (canonical: string): string[] =>
    computeFindings({
      crawlId: 'c',
      pages: [
        {
          url: 'https://x.example/',
          finalUrl: 'https://x.example/',
          status: 200,
          redirectChain: ['https://x.example/'],
          title: 'T',
          description: 'd',
          canonical,
          internalLinks: [],
          jsonLd: [],
        } as unknown as PageFacts,
      ],
      statusByUrl: new Map(),
      unreadable: new Set(),
    }).map(({ category }) => category);

  it('leaves a canonical on another host to the wrong-domain check', () => {
    expect(categories('https://x.example/unseen')).toEqual(['canonical-non-200']);
    expect(categories('https://other.example/')).toEqual([]);
  });
});
