import { findDeclines, type PeriodRow } from './find-declines';

const thresholds = {
  positionWorsenBeyondControl: 3,
  clicksDropPercentBeyondControl: 25,
  minImpressionsInWindow: 100,
};

type Numbers = [clicks: number, impressions: number, position?: number];
/** Page, query, the earlier period and the last one. */
type Line = [page: string, query: string, before: Numbers | null, now: Numbers | null];

function find(lines: Line[], pages: { observed?: string[]; changed?: string[] } = {}, own = {}) {
  const rows = (at: 2 | 3): PeriodRow[] =>
    lines.flatMap((line) => {
      const numbers = line[at];
      return numbers
        ? [{ page: line[0], query: line[1], clicks: numbers[0], impressions: numbers[1], position: numbers[2] ?? 5 }]
        : [];
    });
  return findDeclines({
    before: rows(2),
    now: rows(3),
    thresholds: { ...thresholds, ...own },
    isObserved: (page) => pages.observed?.includes(page) ?? false,
    isChanged: (page) => pages.changed?.includes(page) ?? false,
  });
}
const names = (result: ReturnType<typeof find>): string[] => result.declines.map(({ page }) => page);

const STEADY: Line = ['/steady', 'a', [1000, 10_000], [1000, 10_000]];

describe('findDeclines', () => {
  it('reports a declining page with its numbers and the queries behind it, and not a stable one', () => {
    const result = find([
      STEADY,
      ['/down', 'big', [80, 800, 4], [20, 500, 9.04]],
      ['/down', 'small', [20, 200, 6], [15, 200, 6]],
      ['/down', 'grew', [1, 50, 3], [9, 50, 3]],
      ['/down', 'gone', [10, 100, 7], null],
    ]);
    expect(result).toEqual({
      checkedPages: 2,
      observedPages: 0,
      tooFewImpressions: 0,
      declines: [
        {
          page: '/down',
          reasons: ['clicks', 'impressions', 'position'],
          clicks: { before: 111, now: 44, dropPercent: 60.4, restDropPercent: 0 },
          impressions: { before: 1150, now: 750, dropPercent: 34.8, restDropPercent: 0 },
          position: { before: 4.5, now: 7.8, worseBy: 3.4, restWorseBy: 0 },
          queries: [
            { query: 'big', clicks: { before: 80, now: 20 }, impressions: { before: 800, now: 500 }, position: { before: 4, now: 9 } },
            { query: 'gone', clicks: { before: 10, now: 0 }, impressions: { before: 100, now: 0 }, position: { before: 7, now: null } },
            { query: 'small', clicks: { before: 20, now: 15 }, impressions: { before: 200, now: 200 }, position: { before: 6, now: 6 } },
          ],
        },
      ],
    });
  });

  it('does not blame a page for a drop of the whole site', () => {
    const site = (now: number): Line[] => [
      ['/a', 'a', [1000, 10_000], [500, 5000]],
      ['/b', 'b', [1000, 10_000], [500, 5000]],
      ['/c', 'c', [1000, 10_000], [now, 5000]],
    ];
    expect(names(find(site(500)))).toEqual([]);
    // 24 points more than the site, then 26.
    expect(names(find(site(260)))).toEqual([]);
    const [worst] = find(site(240)).declines;
    expect(worst).toMatchObject({ page: '/c', reasons: ['clicks'], clicks: { dropPercent: 76, restDropPercent: 50 } });
  });

  it('does not count the page itself as the rest of the site', () => {
    const [down] = find([['/main', 'a', [5000, 9000], [1000, 9000]], ['/b', 'b', [100, 1000], [100, 1000]]]).declines;
    expect(down).toMatchObject({ page: '/main', clicks: { dropPercent: 80, restDropPercent: 0 } });
  });

  it('does not report a page that stayed the same while the rest grew', () => {
    expect(names(find([['/a', 'a', [500, 5000, 5], [500, 5000, 5]], ['/b', 'b', [500, 5000, 9], [5000, 50_000, 2]]]))).toEqual([]);
  });

  it('leaves out pages with too few impressions before, and keeps a page that vanished', () => {
    const result = find([STEADY, ['/few', 'a', [30, 99], [0, 0]], ['/enough', 'a', [30, 100], null], ['/new', 'a', null, [5, 500]]]);
    expect(names(result)).toEqual(['/enough']);
    expect(result).toMatchObject({ tooFewImpressions: 2, checkedPages: 2 });
    expect(result.declines[0]).toMatchObject({ reasons: ['clicks', 'impressions'], clicks: { dropPercent: 100 }, position: null });
  });

  it('does not report a drop that chance explains', () => {
    // 9 to 3 clicks is a drop of 67%, but happens on its own.
    expect(names(find([STEADY, ['/a', 'a', [9, 1000], [3, 1000]]]))).toEqual([]);
    expect(names(find([STEADY, ['/a', 'a', [30, 1000], [10, 1000]]]))).toEqual(['/a']);
  });

  it('uses the limits of the settings', () => {
    const lines: Line[] = [STEADY, ['/a', 'a', [1000, 10_000, 5], [800, 10_000, 7]]];
    expect(names(find(lines))).toEqual([]);
    expect(find(lines, {}, { clicksDropPercentBeyondControl: 15 }).declines[0]!.reasons).toEqual(['clicks']);
    expect(find(lines, {}, { positionWorsenBeyondControl: 1.5 }).declines[0]!.reasons).toEqual(['position']);
    expect(find(lines, {}, { minImpressionsInWindow: 20_000 }).tooFewImpressions).toBe(2);
  });

  it('ignores clicks of the rest of the site that are too few to show a trend', () => {
    const rest = (clicks: number): Line => ['/b', 'b', [clicks, 1000], [0, 1000]];
    const page: Line = ['/a', 'a', [100, 1000], [30, 1000]];
    expect(names(find([page, rest(29)]))).toEqual(['/a']);
    expect(names(find([page, rest(30)]))).not.toContain('/a');
  });

  describe('position', () => {
    const only = (lines: Line[]) => find(lines).declines.map(({ page, reasons }) => [page, ...reasons]);

    it('is worse only when it falls by more than the rest of the site', () => {
      const page = (now: number): Line => ['/a', 'a', [10, 1000, 5], [10, 1000, now]];
      const rest = (now: number): Line => ['/b', 'b', [10, 1000, 5], [10, 1000, now]];
      expect(only([page(8), rest(5)])).toEqual([]);
      expect(only([page(8.1), rest(5)])).toEqual([['/a', 'position']]);
      expect(only([page(8.1), rest(6)])).toEqual([]);
      // The rest became better, which is no loss for this page.
      expect(only([page(7), rest(1)])).toEqual([]);
      expect(find([page(10), rest(6)]).declines[0]!.position).toEqual({ before: 5, now: 10, worseBy: 5, restWorseBy: 1 });
    });

    it('does not fall when a page wins new queries at a low position', () => {
      expect(only([STEADY, ['/a', 'a', [10, 1000, 2], [10, 1000, 2]], ['/a', 'new', null, [5, 5000, 40]]])).toEqual([]);
    });

    it('counts a query for the smaller of its impressions', () => {
      // Seen 3 times at position 90: that says little about 1,000 impressions before.
      expect(only([STEADY, ['/a', 'a', [10, 1000, 2], [10, 1000, 2]], ['/a', 'odd', [0, 1000, 5], [0, 3, 90]], ['/a', 'more', null, [0, 1000, 5]]])).toEqual([]);
    });

    it('needs enough impressions in both periods, and names the queries that fell most', () => {
      expect(only([STEADY, ['/a', 'a', [0, 100, 2], [0, 99, 50]]])).toEqual([]);
      const { queries } = find([
        STEADY,
        ['/a', 'far', [1, 100, 2], [1, 100, 12]],
        ['/a', 'heavy', [1, 1000, 2], [1, 1000, 7]],
        ['/a', 'better', [1, 100, 9], [1, 100, 1]],
        ['/a', 'lost', [1, 100, 9], null],
      ]).declines[0]!;
      expect(queries.map(({ query }) => query)).toEqual(['heavy', 'far']);
    });
  });

  it('leaves out pages under observation, and does not measure others by changed pages', () => {
    const lines: Line[] = [
      ['/a', 'a', [1000, 10_000], [500, 10_000]],
      ['/changed', 'b', [9000, 10_000], [900, 10_000]],
      STEADY,
    ];
    // Without the note, the changed page makes it look like a drop of the whole site.
    expect(names(find(lines))).toEqual(['/changed']);
    const result = find(lines, { observed: ['/changed'], changed: ['/changed'] });
    expect(names(result)).toEqual(['/a']);
    expect(result).toMatchObject({ observedPages: 1, checkedPages: 2 });
    // Changed, but not under observation any more: still reported, and measured by the others.
    expect(find(lines, { changed: ['/changed'] }).declines[0]).toMatchObject({ page: '/changed', clicks: { restDropPercent: 25 } });
  });

  it('puts the page that lost most clicks first, then most impressions', () => {
    expect(
      names(find([STEADY, ['/a', 'a', [100, 1000], [20, 1000]], ['/c', 'c', [0, 1000], [0, 100]], ['/d', 'd', [0, 9000], [0, 100]], ['/b', 'b', [900, 1000], [200, 1000]]])),
    ).toEqual(['/b', '/a', '/d', '/c']);
  });

  it('works for a site with one page, and for no rows', () => {
    expect(names(find([['/', 'a', [100, 1000, 3], [20, 1000, 3]]]))).toEqual(['/']);
    expect(find([])).toEqual({ declines: [], checkedPages: 0, observedPages: 0, tooFewImpressions: 0 });
    expect(names(find([['/', 'a', [0, 0, 0], [0, 0, 0]]], {}, { minImpressionsInWindow: 0 }))).toEqual([]);
  });
});
