import type { BreakdownRow } from './breakdowns';
import { findCanonicalDifferences } from './canonical-choice';
import {
  appearanceReport,
  clicksTrend,
  findQueriesCloseToTop,
  findWeakMobilePages,
  totals,
  totalsBy,
} from './search-reports';
import type { SeoRankingRow } from './types';

const m = (clicks: number, impressions: number, position: number) => ({ clicks, impressions, position });

describe('totals', () => {
  it('weighs positions by impressions', () => {
    expect(totals([m(10, 100, 2), m(0, 300, 6)])).toEqual({ clicks: 10, impressions: 400, ctr: 0.025, position: 5 });
    expect(totals([])).toEqual({ clicks: 0, impressions: 0, ctr: 0, position: 0 });
  });

  it('sorts groups by clicks, then impressions', () => {
    const rows = [{ g: 'a', ...m(1, 5, 1) }, { g: 'b', ...m(1, 9, 1) }, { g: 'c', ...m(2, 2, 1) }, { g: 'a', ...m(0, 1, 1) }];
    expect(totalsBy(rows, (row) => row.g).map(({ key, impressions }) => [key, impressions])).toEqual([['c', 2], ['b', 9], ['a', 6]]);
  });
});

describe('clicksTrend', () => {
  it.each([
    [500, 29, { direction: 'up', changePercent: 1624 }],
    [40, 0, { direction: 'up' }],
    [100, 60, { direction: 'up', changePercent: 67 }],
    [100, 200, { direction: 'down', changePercent: -50 }],
    [30, 0, { direction: 'up' }],
    [29, 0, { direction: 'no clear change' }],
    [45, 30, { direction: 'no clear change' }],
    [0, 0, { direction: 'no clear change' }],
    [10_000, 9_900, { direction: 'no clear change' }],
  ])('%d after %d', (now, before, trend) => expect(clicksTrend(now, before)).toEqual(trend));
});

describe('findWeakMobilePages', () => {
  const page = (name: string, mobile: ReturnType<typeof m>, desktop: ReturnType<typeof m>): BreakdownRow[] => [
    { page: name, group: 'MOBILE', ...mobile },
    { page: name, group: 'DESKTOP', ...desktop },
  ];
  // Everywhere mobile gets half the clicks of desktop, one position lower.
  const usual = ['/a', '/b', '/c'].flatMap((name) => page(name, m(50, 1000, 6), m(100, 1000, 5)));

  it('finds nothing when every page differs as the site does', () => {
    expect(findWeakMobilePages(usual)).toEqual({ compared: 3, weak: [] });
  });

  it('finds a page with a worse position on mobile', () => {
    const { weak } = findWeakMobilePages([...usual, ...page('/slow', m(20, 400, 9.5), m(40, 400, 5))]);
    expect(weak).toEqual([
      { page: '/slow', mobilePosition: 9.5, desktopPosition: 5, mobileClicks: 20, expectedMobileClicks: 20, reasons: ['position'] },
    ]);
    // 2.9 places more than elsewhere.
    expect(findWeakMobilePages([...usual, ...page('/ok', m(20, 400, 8.9), m(40, 400, 5))]).weak).toEqual([]);
  });

  it('finds a page with clearly fewer clicks on mobile, most missed first', () => {
    const { weak } = findWeakMobilePages([
      ...usual,
      ...page('/few', m(5, 1000, 6), m(100, 1000, 5)),
      ...page('/fewest', m(10, 4000, 6), m(100, 1000, 5)),
    ]);
    expect(weak.map(({ page: name, reasons }) => [name, reasons])).toEqual([['/fewest', ['clicks']], ['/few', ['clicks']]]);
  });

  it.each([
    ['few impressions on mobile', page('/x', m(0, 199, 20), m(50, 1000, 5))],
    ['few impressions on desktop', page('/x', m(0, 1000, 20), m(50, 199, 5))],
    ['clicks that chance explains', page('/x', m(12, 400, 6), m(40, 400, 5))],
    ['no clicks on desktop either', page('/x', m(0, 1000, 6), m(0, 1000, 5))],
    ['few desktop clicks to go by', page('/x', m(0, 5000, 6), m(1, 200, 5))],
    ['no mobile results at all', [{ page: '/x', group: 'DESKTOP', ...m(50, 1000, 5) }]],
  ])('does not report %s', (_, rows) => {
    expect(findWeakMobilePages([...usual, ...rows]).weak).toEqual([]);
  });

  it.each([
    ['position', page('/big', m(9000, 50_000, 4), m(150, 5000, 9))],
    ['clicks', page('/big', m(4000, 20_000, 5), m(1000, 20_000, 5))],
  ])('is not misled by one large page with a better %s on mobile', (_, big) => {
    const same = ['/a', '/b', '/c', '/d'].flatMap((name) => page(name, m(60, 2000, 6), m(60, 2000, 6)));
    expect(findWeakMobilePages([...big, ...same]).weak).toEqual([]);
  });

  it('goes by the middle page when a large one is even on both', () => {
    const big = page('/big', m(9000, 90_000, 5), m(9000, 90_000, 5));
    const half = ['/a', '/b', '/c', '/d'].flatMap((name) => page(name, m(100, 2000, 9), m(200, 2000, 5)));
    expect(findWeakMobilePages([...big, ...half]).weak).toEqual([]);
  });

  it('goes by the large page when that is easier on the page', () => {
    const big = page('/big', m(9000, 90_000, 9), m(18_000, 90_000, 5));
    const even = ['/a', '/b', '/c', '/d'].flatMap((name) => page(name, m(100, 2000, 5), m(100, 2000, 5)));
    const { weak } = findWeakMobilePages([...big, ...even, ...page('/x', m(100, 2000, 9.6), m(200, 2000, 5))]);
    expect(weak.map((entry) => entry.page)).toEqual(['/big']);
  });

  it('leaves the page itself out of what is normal', () => {
    const rest = [
      ...page('/big', m(0, 2000, 9), m(0, 2000, 5)),
      ...['/a', '/b', '/c'].flatMap((name) => page(name, m(0, 200, 5), m(0, 200, 5))),
    ];
    const { weak } = findWeakMobilePages([...rest, ...page('/x', m(0, 2000, 11), m(0, 2000, 5))]);
    expect(weak.map((entry) => entry.page)).toEqual([]);
  });

  it('does not expect more on mobile than on desktop, even when all others do better there', () => {
    const better = ['/a', '/b', '/c', '/d'].flatMap((name) => page(name, m(400, 2000, 4), m(100, 2000, 8)));
    expect(findWeakMobilePages([...better, ...page('/x', m(100, 2000, 6), m(100, 2000, 6))]).weak).toEqual([]);
  });

  it('does not report a certain but small difference', () => {
    const rest = page('/a', m(50_000, 100_000, 5), m(50_000, 100_000, 5));
    expect(findWeakMobilePages([...rest, ...page('/x', m(7100, 100_000, 5), m(10_000, 100_000, 5))]).weak).toEqual([]);
    expect(findWeakMobilePages([...rest, ...page('/x', m(6900, 100_000, 5), m(10_000, 100_000, 5))]).weak).toHaveLength(1);
  });

  it('counts the uncertainty of few clicks elsewhere, on either device', () => {
    const suspect = page('/x', m(600, 10_000, 5), m(1000, 10_000, 5));
    const few = m(60, 1000, 5);
    const many = m(6000, 100_000, 5);
    expect(findWeakMobilePages([...page('/a', few, many), ...suspect]).weak).toEqual([]);
    expect(findWeakMobilePages([...page('/a', many, few), ...suspect]).weak).toEqual([]);
    expect(findWeakMobilePages([...page('/a', many, many), ...suspect]).weak).toHaveLength(1);
  });

  it('expects no number of clicks for a page without desktop clicks', () => {
    expect(findWeakMobilePages([...usual, ...page('/x', m(0, 1000, 16), m(0, 1000, 5))]).weak).toMatchObject([
      { page: '/x', expectedMobileClicks: null, reasons: ['position'] },
    ]);
  });

  it('does not report positions nobody sees', () => {
    expect(findWeakMobilePages([...usual, ...page('/deep', m(0, 400, 58), m(0, 400, 21))]).weak).toEqual([]);
    expect(findWeakMobilePages([...usual, ...page('/seen', m(0, 400, 58), m(0, 400, 20))]).weak).toHaveLength(1);
  });

  it('is careful when the rest of the site has few clicks', () => {
    const suspect = page('/x', m(600, 10_000, 6), m(1000, 10_000, 5));
    const rest = (n: number) => page('/a', m(n, 1000, 6), m(n, 1000, 5));
    expect(findWeakMobilePages([...rest(60), ...suspect]).weak).toEqual([]);
    expect(findWeakMobilePages([...rest(400), ...suspect]).weak).toHaveLength(1);
  });

  it('does not judge clicks when the rest of the site has few', () => {
    const quiet = page('/a', m(5, 1000, 6), m(29, 1000, 5));
    expect(findWeakMobilePages([...quiet, ...page('/x', m(0, 1000, 6), m(200, 1000, 5))]).weak).toEqual([]);
    expect(findWeakMobilePages([...quiet, ...page('/x', m(0, 1000, 16), m(200, 1000, 5))]).weak).toMatchObject([
      { page: '/x', expectedMobileClicks: null, reasons: ['position'] },
    ]);
  });

  it('cannot compare one page with itself', () => {
    expect(findWeakMobilePages(page('/x', m(0, 1000, 60), m(500, 1000, 1)))).toEqual({ compared: 1, weak: [] });
    expect(findWeakMobilePages([])).toEqual({ compared: 0, weak: [] });
  });
});

describe('findQueriesCloseToTop', () => {
  const row = (query: string, page: string, impressions: number, position: number): SeoRankingRow => ({
    query, page, date: '2026-12-01', clicks: 1, impressions, ctr: 0, position,
  });

  it('takes the best page of each query, at positions 4 to 10', () => {
    const rows = [
      row('two days', '/a', 60, 8), row('two days', '/a', 60, 10),
      row('four', '/a', 100, 4), row('ten', '/a', 100, 10),
      row('top', '/a', 500, 3.9), row('far', '/a', 500, 10.1), row('rare', '/a', 99, 5),
      row('two pages', '/bad', 900, 30), row('two pages', '/good', 200, 5),
      row('won already', '/first', 200, 1), row('won already', '/other', 900, 7),
      row('lucky page', '/rare', 3, 1), row('lucky page', '/main', 300, 6),
    ];
    expect(findQueriesCloseToTop(rows, null).map(({ query, page, position }) => [query, page, position])).toEqual([
      ['lucky page', '/main', 6], ['two pages', '/good', 5], ['two days', '/a', 9], ['four', '/a', 4], ['ten', '/a', 10],
    ]);
  });

  it('marks brand queries when it can', () => {
    const rows = [row('acme', '/a', 200, 5), row('roof', '/a', 100, 5)];
    expect(findQueriesCloseToTop(rows, (query) => query === 'acme').map(({ isBrand }) => isBrand)).toEqual([true, false]);
    expect(findQueriesCloseToTop(rows, null)[0]).not.toHaveProperty('isBrand');
  });
});

describe('appearanceReport', () => {
  it('shows each feature, also one that is gone', () => {
    const f = (group: string, clicks: number): BreakdownRow => ({ group, ...m(clicks, 10 * clicks, 3) });
    expect(
      appearanceReport([f('FAQ', 2), f('FAQ', 3)], [f('REVIEW', 4)], [{ type: 'FAQ', pages: [{ page: '/a', ...m(5, 50, 3) }] }]),
    ).toEqual([
      { type: 'FAQ', clicks: 5, impressions: 50, previousClicks: 0, previousImpressions: 0, pages: ['/a'] },
      { type: 'REVIEW', clicks: 0, impressions: 0, previousClicks: 4, previousImpressions: 40, pages: [] },
    ]);
  });
});

describe('findCanonicalDifferences', () => {
  const inspection = (url: string, userCanonical?: string, googleCanonical?: string, inspectedAt = '2026-12-01') => ({
    url,
    inspectedAt,
    inspection: { inspectionResult: { indexStatusResult: { userCanonical, googleCanonical } } },
  });
  const A = 'https://a.example/x';

  it('reports a different choice, and a choice where the page declares none', () => {
    expect(
      findCanonicalDifferences([
        inspection(A, A, 'https://a.example/y'),
        inspection('https://a.example/z', undefined, A),
      ]),
    ).toEqual({
      inspected: 2,
      differences: [
        { url: A, declared: A, chosenByGoogle: 'https://a.example/y', inspectedAt: '2026-12-01' },
        { url: 'https://a.example/z', declared: null, chosenByGoogle: A, inspectedAt: '2026-12-01' },
      ],
    });
  });

  it('reports a redirect that declares a canonical', () => {
    const status = { userCanonical: A, googleCanonical: 'https://a.example/y', coverageState: 'Page with redirect' };
    expect(findCanonicalDifferences([{ url: A, inspectedAt: '2026-12-01', inspection: { indexStatusResult: status } }]).differences).toHaveLength(1);
  });

  it.each([
    [inspection(A, A, A)],
    [inspection(A, 'HTTPS://A.example:443/x', A)],
    [inspection(A, undefined, A)],
    [inspection('https://a.example/x?utm=1', A, A)],
    [inspection('https://a.example/caf%c3%a9', 'https://a.example/caf%c3%a9', 'https://a.example/caf%C3%A9')],
    [inspection('https://a.example/caf%c3%a9', undefined, 'https://a.example/caf%C3%A9')],
    [{ url: 'http://a.example/x', inspectedAt: '2026-12-01', inspection: { indexStatusResult: { googleCanonical: A, coverageState: 'Page with redirect' } } }],
    [inspection(A, A, undefined)],
    [inspection(A, A, '')],
    [{ url: A, inspectedAt: '2026-12-01', inspection: null }],
    [inspection('not a url', A, 'https://a.example/y')],
  ])('does not report %j', (entry) => {
    expect(findCanonicalDifferences([entry]).differences).toEqual([]);
  });

  it('uses the latest inspection, in either order', () => {
    const old = inspection(A, A, 'https://a.example/y', '2026-11-01');
    const now = inspection(`${A}#top`, A, A, '2026-12-01');
    expect(findCanonicalDifferences([old, now]).differences).toEqual([]);
    expect(findCanonicalDifferences([now, old]).differences).toEqual([]);
  });

  it('reads answers stored with the HTTP response around them', () => {
    const { inspection: body } = inspection(A, A, 'https://a.example/y');
    expect(findCanonicalDifferences([{ url: A, inspectedAt: '2026-12-01', inspection: { data: body, config: {} } }]).differences).toHaveLength(1);
  });
});
