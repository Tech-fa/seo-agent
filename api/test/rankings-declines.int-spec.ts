import type { PackToolContext } from '../src/core/sdk';
import { SqliteStore } from '../src/core/store/sqlite-store';
import { StoreService } from '../src/core/store/store.service';
import seoPack from '../src/agents/seo';
import { runHasOnpageEvidenceForUrl } from '../src/agents/seo/onpage';
import { storeRankingRows } from '../src/agents/seo/search-console/rankings-store';

const SITE = 'https://acme.example';
const THROUGH = '2026-12-20';

/** Days before the last day with data. */
const day = (back: number): string => new Date(Date.parse(THROUGH) - back * 86_400_000).toISOString().slice(0, 10);

interface Answer {
  [key: string]: unknown;
  problem?: string;
  before: { start: string };
  now: { start: string };
  decliningPages: number;
  shownPages: number;
  pages: { page: string }[];
}

describe('seo.rankings_declines', () => {
  let store: StoreService;
  beforeEach(() => {
    store = new StoreService();
    store.attachForTests(new SqliteStore(':memory:'));
    store.put('instances', { id: 'i', workspaceId: 'w', kindId: 'seo', settings: {} });
  });

  /** One row a day from `from` to `to` days back, both included. */
  const seed = (page: string, from: number, to: number, clicks: number, impressions = 100, instanceId = 'i', query = 'roof'): void => {
    const rows = [];
    for (let back = from; back >= to; back -= 1) {
      rows.push({ page: `${SITE}${page}`, query, date: day(back), clicks, impressions, ctr: 0, position: 5 });
    }
    storeRankingRows(store, {
      instanceId,
      workspaceId: 'w',
      property: `${SITE}/`,
      dataThrough: THROUGH,
      isFirstRun: false,
      rows,
    });
  };
  const call = async (input: Record<string, unknown> = {}): Promise<Answer> => {
    const tool = seoPack.tools!.find(({ name }) => name === 'rankings_declines')!;
    const ctx = { store, instanceId: 'i', workspaceId: 'w' } as unknown as PackToolContext;
    return (await tool.handler(ctx, input)) as Answer;
  };
  const pages = (answer: Answer): string[] => answer.pages.map(({ page }) => page.slice(SITE.length));
  const change = (page: string, extra: Record<string, unknown>): void => {
    store.put('changes', { id: page, workspaceId: 'w', instanceId: 'i', pushed: true, targets: [`${SITE}${page}`], recordedAt: `${day(10)}T10:00:00Z`, ...extra });
  };

  it('compares two equal periods and shows them', async () => {
    seed('/steady', 55, 0, 10);
    seed('/down', 55, 28, 10);
    seed('/down', 27, 0, 2);
    const answer = await call();
    expect(answer).toMatchObject({
      now: { start: '2026-11-23', end: '2026-12-20' },
      before: { start: '2026-10-26', end: '2026-11-22' },
      decliningPages: 1, shownPages: 1, checkedPages: 2, recentlyChangedPages: 0, movedPages: 0, tooFewImpressions: 0,
      site: { clicks: { before: 560, now: 336, dropPercent: 40 } },
    });
    expect(answer.pages).toEqual([
      expect.objectContaining({ page: `${SITE}/down`, reasons: ['clicks'], clicks: { before: 280, now: 56, dropPercent: 80, restDropPercent: 0 } }),
    ]);
    // Unknown without a year of data.
    expect(answer.pages[0]).not.toHaveProperty('lastYear');
    // The last week is as low as the week before it.
    expect(await call({ weeks: 1 })).toMatchObject({ now: { start: '2026-12-14' }, before: { start: '2026-12-07', end: '2026-12-13' }, pages: [] });
  });

  it('compares with the same weeks of last year, and shows them next to a drop', async () => {
    // The same 28 days, 364 days earlier. This page falls every winter.
    seed('/season', 419, 392, 10);
    seed('/season', 391, 364, 2);
    seed('/season', 55, 28, 10);
    seed('/season', 27, 0, 2);
    seed('/slow', 391, 364, 10);
    seed('/slow', 55, 0, 3);
    seed('/steady', 800, 0, 10);
    const recent = await call();
    expect(recent.pages).toEqual([expect.objectContaining({ page: `${SITE}/season`, lastYear: { before: 280, now: 56 } })]);
    const yearly = await call({ compareWith: 'last_year' });
    expect(yearly.before).toEqual({ start: '2025-11-24', end: '2025-12-21' });
    expect(new Date(yearly.before.start).getUTCDay()).toBe(new Date(yearly.now.start).getUTCDay());
    expect(pages(yearly)).toEqual(['/slow']);
    expect(yearly.pages[0]).not.toHaveProperty('lastYear');
  });

  it('says that a page has no last year', async () => {
    seed('/steady', 419, 0, 10);
    seed('/new', 55, 28, 10);
    seed('/new', 27, 0, 2);
    expect((await call()).pages).toEqual([expect.objectContaining({ lastYear: null })]);
  });

  it('counts the days without rows of a site that vanished', async () => {
    seed('/a', 90, 14, 10);
    expect(await call()).toMatchObject({ now: { end: day(14) } });
    store.put('seo_pull_state', { id: 'i', instanceId: 'i', dataThrough: THROUGH });
    expect(await call()).toMatchObject({ now: { end: THROUGH }, decliningPages: 1, site: { clicks: { before: 280, now: 140 } } });
    store.put('seo_pull_state', { id: 'i', instanceId: 'i', dataThrough: day(30) });
    expect(await call()).toMatchObject({ now: { end: day(14) } });
  });

  it('does not count days that Google has no data for yet', async () => {
    seed('/a', 90, 2, 10);
    store.put('seo_pull_state', { id: 'i', instanceId: 'i', dataThrough: THROUGH });
    store.put('seo_pull_state', { id: 'i:dates', instanceId: 'i', first: day(400), last: day(2) });
    expect(await call()).toMatchObject({ now: { end: day(2) }, site: { clicks: { dropPercent: 0 } } });
  });

  it('names a page that moved, and does not call it a decline', async () => {
    seed('/steady', 55, 0, 10);
    for (let i = 0; i < 4; i += 1) {
      seed(`/old${i}`, 55, 28, 10, 100, 'i', `q${i}`);
      seed(`/new${i}`, 27, 0, 10, 100, 'i', `q${i}`);
    }
    const answer = await call();
    expect(answer).toMatchObject({ decliningPages: 0, movedPages: 4 });
    expect(answer.moved).toHaveLength(3);
    expect(answer.moved).toContainEqual({ page: `${SITE}/old0`, to: `${SITE}/new0` });
  });

  it('says when there is not enough data', async () => {
    expect(await call()).toEqual({ problem: 'There is no Search Console data yet.' });
    seed('/a', 54, 0, 10);
    expect(await call()).toEqual({
      dataThrough: THROUGH,
      problem: 'Not enough data: comparing needs 2026-10-26, and the data starts on 2026-10-27. Use fewer weeks.',
    });
    expect((await call({ compareWith: 'last_year' })).problem).toContain('or weeks_before');
    expect(await call({ weeks: 3 })).toMatchObject({ checkedPages: 1, pages: [] });
  });

  it('leaves out pages with a change under observation, in any spelling', async () => {
    seed('/steady', 55, 0, 10);
    for (const page of ['/observed', '/stuck/', '/done', '/unpushed', '/reverted']) {
      seed(page, 55, 28, 1);
      seed(page, 27, 0, 0);
    }
    change('/observed', { state: 'observing', targets: [`${SITE.toUpperCase()}/observed/`] });
    change('/stuck', { state: 'stuck' });
    change('/unpushed', { state: 'observing', pushed: false });
    change('/done', { state: 'complete', window: { startAt: day(50), endAt: day(29) } });
    // Reverted two days ago: the cause is known and undone.
    change('/reverted', { state: 'complete', verdict: 'revert', window: { startAt: day(23), endAt: day(2) } });
    const answer = await call();
    expect(pages(answer).sort()).toEqual(['/done', '/unpushed']);
    expect(answer.recentlyChangedPages).toBe(3);
  });

  it('does not measure other pages by a changed page', async () => {
    seed('/a', 55, 28, 10);
    seed('/a', 27, 0, 5);
    seed('/changed/', 55, 28, 100);
    seed('/changed/', 27, 0, 10);
    expect(pages(await call())).toEqual(['/changed/']);
    const during = async (from: number, to: number): Promise<string[]> => {
      change('/changed', { state: 'complete', targets: [`${SITE}/changed/#top`], window: { startAt: `${day(from)}T00:00:00Z`, endAt: `${day(to)}T00:00:00Z` } });
      return pages(await call());
    };
    // In the earlier period: no measure for others, but reported. In the last one: left out.
    for (const [from, to] of [[70, 55], [45, 40], [28, 28]] as const) {
      expect([from, to, await during(from, to)]).toEqual([from, to, ['/changed/', '/a']]);
    }
    for (const [from, to] of [[27, 27], [15, 10], [0, -5]] as const) {
      expect([from, to, await during(from, to)]).toEqual([from, to, ['/a']]);
    }
    expect(await during(80, 56)).toEqual(['/changed/']);
  });

  it('does not measure by a page that changed between the periods of two years', async () => {
    seed('/a', 391, 364, 10);
    seed('/a', 27, 0, 5);
    seed('/changed', 391, 364, 100);
    seed('/changed', 27, 0, 10);
    const during = (from: number, to: number): void =>
      change('/changed', { state: 'complete', window: { startAt: `${day(from)}T00:00:00Z`, endAt: `${day(to)}T00:00:00Z` } });
    expect(pages(await call({ compareWith: 'last_year' }))).toEqual(['/changed']);
    during(200, 100);
    expect(pages(await call({ compareWith: 'last_year' }))).toEqual(['/changed', '/a']);
  });

  it('uses every row, the limits of the settings, and only its own data', async () => {
    for (let i = 0; i < 200; i += 1) {
      seed('/busy', 55, 28, 1, 10, 'i', `query ${i}`);
      seed('/busy', 27, 0, 1, 10, 'i', `query ${i}`);
    }
    seed('/down', 55, 28, 10, 100);
    seed('/down', 27, 0, 7, 100);
    seed('/other', 200, 28, 10, 100, 'other');
    expect(await call()).toMatchObject({ checkedPages: 2, pages: [expect.objectContaining({ page: `${SITE}/down` })] });
    store.patch('instances', 'i', { settings: { measurementThresholds: { clicksDropPercentBeyondControl: 31 } } });
    expect((await call()).pages).toEqual([]);
  });

  it('fits in an answer of 2,000 characters, and says how many pages there are', async () => {
    for (let i = 0; i < 20; i += 1) {
      seed(`/steady${i}`, 55, 0, 100);
    }
    for (let i = 0; i < 12; i += 1) {
      seed(`/some-long-service-page-name-${i}`, 55, 28, 10 + i);
      seed(`/some-long-service-page-name-${i}`, 27, 0, 1);
    }
    const answer = await call();
    expect(JSON.stringify(answer).length).toBeLessThan(2000);
    expect(answer.decliningPages).toBe(12);
    expect(answer.shownPages).toBe(answer.pages.length);
    expect(answer.shownPages).toBeGreaterThanOrEqual(2);
    expect(pages(answer)[0]).toBe('/some-long-service-page-name-11');
    const all = pages(answer);
    while (all.length < 12) {
      all.push(...pages(await call({ skip: all.length })));
    }
    expect(new Set(all).size).toBe(12);
    expect(await call({ skip: 12 })).toMatchObject({ decliningPages: 12, shownPages: 0, pages: [] });
  });

  it('drops the queries when they do not fit, and shows a page in any case', async () => {
    seed('/steady', 55, 0, 100);
    for (const query of ['1', '2', '3']) {
      seed('/a', 55, 28, 10, 100, 'i', query.repeat(600));
    }
    const long = await call();
    expect(long.pages).toEqual([expect.objectContaining({ page: `${SITE}/a`, queries: 'too long to show' })]);
    expect(JSON.stringify(long).length).toBeLessThan(2000);
    seed(`/${'x'.repeat(2000)}`, 55, 28, 50);
    expect(await call()).toMatchObject({ decliningPages: 2, shownPages: 1 });
  });

  it('refuses other input', async () => {
    for (const input of [{ weeks: 0 }, { weeks: 1.5 }, { weeks: 27 }, { skip: -1 }, { skip: 0.5 }, { compareWith: 'x' }]) {
      await expect(call(input)).rejects.toThrow('must be');
    }
  });

  it('has a task that reviews and cannot edit, and is no evidence for an edit', async () => {
    const tool = seoPack.tools!.find(({ name }) => name === 'rankings_declines')!;
    expect(tool.readOnly).toBe(true);
    const task = seoPack.seedTasks!.find(({ slug }) => slug === 'review_declining_page')!;
    expect(task.allowedTools).toEqual(['seo.rankings_declines', 'seo.index_inspect', 'seo.onpage_review', 'seo.onpage_ctr_gap', 'seo.onpage_link_candidates']);
    expect(task.limits).toEqual({ cooldownHours: 72, requiresData: ['rankings'] });
    const known = seoPack.tools!.map(({ name }) => `seo.${name}`);
    expect(task.allowedTools!.filter((name) => !known.includes(name))).toEqual([]);
    seed('/steady', 55, 0, 10);
    seed('/down', 55, 28, 10);
    seed('/down', 27, 0, 2);
    const resultSummary = JSON.stringify(await call());
    expect(resultSummary).toContain(`${SITE}/down`);
    expect(runHasOnpageEvidenceForUrl([{ name: 'seo.rankings_declines', resultSummary }], `${SITE}/down`)).toBe(false);
  });
});
