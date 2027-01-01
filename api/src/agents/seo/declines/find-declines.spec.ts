import { findDeclines, pageKey, type PeriodRow } from './find-declines';

const thresholds = {
  positionWorsenBeyondControl: 3,
  clicksDropPercentBeyondControl: 25,
  minImpressionsInWindow: 100,
};

type Numbers = [clicks: number, impressions: number, position?: number];
/** Page, query, the earlier period and the last one. */
type Line = [page: string, query: string, before: Numbers | null, now: Numbers | null];

function find(lines: Line[], pages: { recent?: string[]; changed?: string[] } = {}, own = {}) {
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
    recentlyChanged: new Set(pages.recent),
    changed: new Set(pages.changed),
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
      recentlyChangedPages: 0,
      moved: [],
      site: {
        clicks: { before: 1111, now: 1044, dropPercent: 6 },
        impressions: { before: 11_150, now: 10_750, dropPercent: 3.6 },
      },
      tooFewImpressions: 0,
      declines: [
        {
          page: '/down',
          reasons: ['clicks', 'position'],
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

  it('shows no drop of the rest when it grew', () => {
    const page: Line = ['/a', 'a', [500, 5000, 5], [100, 5000, 10]];
    const grew = (i: number): Line => [`/b${i}`, `b${i}`, [500, 5000, 9], [900, 9000, 4]];
    for (const rest of [[1], [1, 2, 3, 4, 5]]) {
      expect(find([page, ...rest.map(grew)]).declines).toEqual([
        expect.objectContaining({
          clicks: expect.objectContaining({ restDropPercent: 0 }),
          impressions: expect.objectContaining({ restDropPercent: 0 }),
          position: expect.objectContaining({ restWorseBy: 0 }),
        }),
      ]);
    }
  });

  it('counts every page in the totals of the site', () => {
    const lines: Line[] = [STEADY, ['/few', 'a', [5, 9], [0, 0]], ['/changed', 'a', [10, 1000], [10, 1000]], ['/new', 'a', null, [3, 50]]];
    expect(find(lines, { recent: ['/changed'], changed: ['/changed'] }).site).toEqual({
      clicks: { before: 1015, now: 1013, dropPercent: 0.2 },
      impressions: { before: 11_009, now: 11_050, dropPercent: -0.4 },
    });
  });

  it('measures each page by the others, also next to a changed page', () => {
    const lines: Line[] = [
      ['/changed', 'a', [900, 9000], [100, 9000]],
      ['/a', 'b', [500, 5000], [100, 5000]],
      ['/b', 'c', [500, 5000], [500, 5000]],
    ];
    expect(find(lines, { changed: ['/changed'] }).declines.map(({ page, clicks }) => [page, clicks.restDropPercent])).toEqual([
      ['/changed', 40],
      ['/a', 0],
    ]);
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
    expect(names(find([STEADY, ['/a', 'a', [28, 1000], [10, 1000]]]))).toEqual([]);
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

    it('ignores the rest of the site when it has too few impressions', () => {
      const rest = (impressions: number): Line => ['/b', 'b', [0, impressions, 1], [0, impressions, 50]];
      const page: Line = ['/a', 'a', [10, 1000, 5], [10, 1000, 10]];
      expect(only([page, rest(99)])).toEqual([['/a', 'position']]);
      expect(only([page, rest(100)])).toEqual([['/b', 'position']]);
    });

    it('is unknown, not wrong, without a query of both periods', () => {
      const lines: Line[] = [['/a', 'old', [100, 1000], null], ['/a', 'new', null, [1, 1000]]];
      const [decline] = find(lines, {}, { minImpressionsInWindow: 0 }).declines;
      expect(decline).toMatchObject({ reasons: ['clicks'], position: null });
      const alone = find([['/a', 'a', [10, 1000, 5], [10, 1000, 10]]], {}, { minImpressionsInWindow: 0 });
      expect(alone.declines[0]!.position).toMatchObject({ worseBy: 5, restWorseBy: 0 });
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

  describe('impressions', () => {
    const page = (clicks: [number, number], impressions: [number, number], position = 5): Line => ['/a', 'a', [clicks[0], impressions[0], position], [clicks[1], impressions[1], position]];
    const reasons = (line: Line) => find([STEADY, line]).declines[0]?.reasons;

    it('need twice the drop of clicks, more than chance and than the rest', () => {
      expect(reasons(page([0, 0], [1000, 510]))).toBeUndefined();
      expect(reasons(page([0, 0], [1000, 490]))).toEqual(['impressions']);
      const half: Line = ['/steady', 'a', [0, 10_000], [0, 5000]];
      expect(names(find([half, page([0, 0], [1000, 400])]))).toEqual([]);
    });

    it('name the queries that lost impressions, not clicks', () => {
      const [decline] = find([STEADY, ['/a', 'much', [0, 900], [0, 100]], ['/a', 'little', [5, 100], [2, 90]]]).declines;
      expect(decline!.reasons).toEqual(['impressions']);
      expect(decline!.queries.map(({ query }) => query)).toEqual(['much', 'little']);
    });

    it('do not matter, like position, when the page brings more visitors', () => {
      expect(reasons(page([100, 180], [5000, 1000]))).toBeUndefined();
      expect(reasons(['/a', 'a', [100, 1000, 3], [150, 1000, 9]])).toBeUndefined();
    });

    it('matter, like position, when clicks rose by no more than chance', () => {
      expect(reasons(page([0, 1], [5000, 1000]))).toEqual(['impressions']);
      expect(reasons(['/a', 'a', [100, 1000, 3], [101, 1000, 9]])).toEqual(['position']);
    });

    it('of the few other pages are ignored when they are too few', () => {
      const rest = (impressions: number): Line => ['/b', 'b', [0, impressions], [0, 0]];
      expect(names(find([page([0, 0], [1000, 200]), rest(99)]))).toEqual(['/a']);
      expect(names(find([page([0, 0], [1000, 200]), rest(100)]))).toEqual([]);
    });
  });

  it('does not report a position beyond two pages of results', () => {
    const page = (before: number): Line => ['/a', 'a', [1, 1000, before], [1, 1000, before + 9]];
    expect(names(find([STEADY, page(20)]))).toEqual(['/a']);
    expect(names(find([STEADY, page(20.5)]))).toEqual([]);
  });

  it('shows at most three queries', () => {
    const lines = [1, 2, 3, 4].map((n): Line => ['/a', `q${n}`, [n * 100, 1000], [0, 1000]]);
    expect(find([STEADY, ...lines]).declines[0]!.queries.map(({ query }) => query)).toEqual(['q4', 'q3', 'q2']);
  });

  describe('with five pages or more', () => {
    /** Pages with 1,000 clicks and 10,000 impressions before, that fall by some percent. */
    const pagesThatFall = (...drops: number[]): Line[] =>
      drops.map((drop, i) => [`/p${i}`, `q${i}`, [1000, 10_000, 5], [10 * (100 - drop), 10_000, 5]]);

    it('measures by the page in the middle, not by one large page', () => {
      const large: Line = ['/large', 'l', [90_000, 100_000], [30_000, 100_000]];
      expect(names(find([large, ...pagesThatFall(0, 0, 0, 40)]))).toEqual(['/large', '/p3']);
      // Four pages: only the sum is left, in which the large page counts most.
      expect(names(find([large, ...pagesThatFall(0, 0, 40)]))).toEqual(['/large']);
    });

    it('does not report what pages of the site usually do', () => {
      // Between -30% and 30% is usual here, so 45% says nothing, and 80% does.
      const usual = [-30, -20, -10, 0, 10, 20, 30];
      expect(names(find(pagesThatFall(...usual, 45)))).toEqual([]);
      expect(names(find(pagesThatFall(...usual, 80)))).toEqual(['/p7']);
      expect(names(find(pagesThatFall(0, 0, 0, 0, 0, 0, 0, 45)))).toEqual(['/p7']);
    });

    it('does not mistake the chance of small pages for a usual difference', () => {
      const small = [-8, -6, -3, 0, 0, 3, 6, 8].map((lost, i): Line => [`/s${i}`, `s${i}`, [40, 1000], [40 - lost, 1000]]);
      expect(names(find([...small, ...pagesThatFall(30)]))).toEqual(['/p0']);
    });

    it('needs three times the usual difference of positions', () => {
      const by = (...worse: number[]): Line[] => worse.map((w, i) => [`/p${i}`, `q${i}`, [0, 1000, 10], [0, 1000, 10 + w]]);
      const usual = [-3, -2, -1, 0, 1, 2, 3];
      expect(names(find(by(...usual, 8)))).toEqual([]);
      expect(names(find(by(...usual, 10)))).toEqual(['/p7']);
    });

    it('shows the drop of the site when it hides the drop of a page', () => {
      const result = find(pagesThatFall(90, 90, 90, 90, 0));
      expect(result.declines).toEqual([]);
      expect(result.site.clicks).toEqual({ before: 5000, now: 1400, dropPercent: 72 });
    });

    it('does not measure by changed pages', () => {
      const lines = pagesThatFall(0, 0, 0, 0, 0, 40, 90, 90, 90, 90, 90, 90);
      expect(names(find(lines))).toEqual([]);
      const changed = ['/p6', '/p7', '/p8', '/p9', '/p10', '/p11'];
      expect(names(find(lines, { changed, recent: changed }))).toEqual(['/p5']);
    });
  });

  describe('searches that moved', () => {
    it('to another page are no decline', () => {
      const moved = find([STEADY, ['/old', 'a', [280, 3000], null], ['/new', 'a', null, [280, 3000]]]);
      expect(moved).toMatchObject({ declines: [], moved: [{ page: '/old', to: '/new' }] });
      // Without clicks, impressions tell.
      expect(find([STEADY, ['/old', 'x', [0, 3000], null], ['/new', 'x', null, [0, 2000]]]).moved).toEqual([{ page: '/old', to: '/new' }]);
    });

    it('of most pages at once do not hide that another page declines', () => {
      const lines = [1, 2, 3, 4, 5, 6].flatMap((n): Line[] => [[`/old${n}`, `q${n}`, [n * 100, 1000], null], [`/new${n}`, `q${n}`, null, [n * 100, 1000]]]);
      const result = find([STEADY, ...lines, ['/down', 'd', [500, 1000], [100, 1000]]]);
      expect(names(result)).toEqual(['/down']);
      expect(result.moved.map(({ to }) => to)).toEqual(['/new6', '/new5', '/new4', '/new3', '/new2', '/new1']);
    });

    it('count from half of what was lost, on the same queries only', () => {
      const won = (clicks: number, query = 'a') =>
        find([STEADY, ['/a', 'a', [200, 3000], [0, 3000]], ['/b', query, [50, 3000], [50 + clicks, 3000]], ['/c', 'a', [0, 50], [20, 50]]]);
      expect(won(79).moved).toEqual([]);
      expect(names(won(79))).toEqual(['/a']);
      expect(won(80).moved).toEqual([{ page: '/a', to: '/b' }]);
      expect(won(200, 'other').moved).toEqual([]);
    });

    it('do not hide a page that only fell in position', () => {
      const result = find([STEADY, ['/a', 'a', [50, 1000, 4], [50, 1100, 12]], ['/a', 'b', [0, 100, 4], [0, 90, 12]], ['/b', 'b', [0, 10], [0, 11]]]);
      expect(result).toMatchObject({ declines: [{ page: '/a', reasons: ['position'] }], moved: [] });
    });

    it('do not count for more than was lost on a query', () => {
      const lines: Line[] = [STEADY, ['/a', 'a', [30, 1000], [0, 1000]], ['/a', 'b', [170, 1000], [0, 1000]], ['/b', 'a', [0, 1000], [900, 1000]]];
      expect(names(find(lines))).toEqual(['/a']);
      const two: Line[] = [...lines, ['/c', 'a', [0, 1000], [900, 1000]], ['/d', 'a', [0, 1000], [900, 1000]], ['/e', 'a', [0, 1000], [900, 1000]]];
      expect(names(find(two))).toEqual(['/a']);
    });
  });

  it('reads the spellings of an address as one page, with the newest one', () => {
    const root = 'https://a.example';
    expect(new Set([`${root}/s`, `${root}/s/`, `${root}/s#faq`, `${root}/s/#faq`, 'HTTPS://A.example/s'].map(pageKey)).size).toBe(1);
    expect(pageKey(`${root}/`)).toBe(pageKey(root));
    expect(new Set([`${root}/s`, `${root}/S`, `${root}/s?id=1`, `${root}/s?id=2`, `http://a.example/s`].map(pageKey)).size).toBe(5);
    expect(find([[`${root}/s/`, 'a', [100, 1000], null], [`${root}/s`, 'a', null, [70, 1000]], [`${root}/s#faq`, 'a', [0, 500], [30, 900]]])).toMatchObject({ declines: [], checkedPages: 1 });
    expect(names(find([[`${root}/s/`, 'a', [100, 1000], null], [`${root}/s#faq`, 'a', null, [10, 1000]]]))).toEqual([`${root}/s`]);
  });

  it('leaves out pages under observation, and does not measure others by changed pages', () => {
    const lines: Line[] = [
      ['/a', 'a', [1000, 10_000], [500, 10_000]],
      ['/changed', 'b', [9000, 10_000], [900, 10_000]],
      STEADY,
    ];
    // Without the note, the changed page makes it look like a drop of the whole site.
    expect(names(find(lines))).toEqual(['/changed']);
    const result = find(lines, { recent: ['/changed'], changed: ['/changed'] });
    expect(names(result)).toEqual(['/a']);
    expect(result).toMatchObject({ recentlyChangedPages: 1, checkedPages: 2 });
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
    expect(find([])).toMatchObject({ declines: [], moved: [], site: { clicks: { before: 0, dropPercent: 0 } } });
    expect(names(find([['/', 'a', [0, 0, 0], [0, 0, 0]]], {}, { minImpressionsInWindow: 0 }))).toEqual([]);
  });
});
