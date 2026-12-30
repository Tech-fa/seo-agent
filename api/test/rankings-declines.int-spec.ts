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
    storeRankingRows(store, instanceId, 'w', rows, THROUGH);
  };
  const call = async (input: Record<string, unknown> = {}): Promise<Record<string, any>> => {
    const tool = seoPack.tools!.find(({ name }) => name === 'rankings_declines')!;
    const ctx = { store, instanceId: 'i', workspaceId: 'w' } as unknown as PackToolContext;
    return (await tool.handler(ctx, input)) as Record<string, any>;
  };
  const pages = (answer: Record<string, any>): string[] => answer.pages.map(({ page }: { page: string }) => page.slice(SITE.length));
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
      decliningPages: 1, shownPages: 1, checkedPages: 2, observedPages: 0, tooFewImpressions: 0,
      rule: expect.stringMatching(/over 25% .* 3 positions, .* 100 impressions/),
    });
    expect(answer.pages).toEqual([
      expect.objectContaining({ page: `${SITE}/down`, reasons: ['clicks'], clicks: { before: 280, now: 56, dropPercent: 80, restDropPercent: 0 } }),
    ]);
    expect(answer).not.toHaveProperty('lastYear');
    // The last week is as low as the week before it.
    expect(await call({ weeks: 1 })).toMatchObject({ now: { start: '2026-12-14' }, before: { start: '2026-12-07', end: '2026-12-13' }, pages: [] });
  });

  it('compares with the same weeks of last year, and shows them next to a drop', async () => {
    // The same 28 days, 364 days earlier. This page falls every winter.
    seed('/season', 391, 364, 2);
    seed('/season', 55, 28, 10);
    seed('/season', 27, 0, 2);
    seed('/slow', 391, 364, 10);
    seed('/slow', 55, 0, 3);
    seed('/steady', 391, 0, 10);
    const recent = await call();
    expect(recent.lastYear).toEqual({ start: '2025-11-24', end: '2025-12-21' });
    expect(recent.pages).toEqual([expect.objectContaining({ page: `${SITE}/season`, lastYear: { clicks: 56, impressions: 2800 } })]);
    const yearly = await call({ compareWith: 'last_year' });
    expect(yearly.before).toEqual({ start: '2025-11-24', end: '2025-12-21' });
    expect(new Date(yearly.before.start).getUTCDay()).toBe(new Date(yearly.now.start).getUTCDay());
    expect(pages(yearly)).toEqual(['/slow']);
    expect(yearly.pages[0]).not.toHaveProperty('lastYear');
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
    for (const page of ['/observed', '/stuck', '/draft', '/done', '/unpushed']) {
      seed(page, 55, 28, 1);
      seed(page, 27, 0, 0);
    }
    change('/observed', { state: 'observing', targets: [`${SITE.toUpperCase()}/observed/`] });
    change('/stuck', { state: 'stuck' });
    change('/draft', { state: 'draft' });
    change('/unpushed', { state: 'observing', pushed: false });
    change('/done', { state: 'complete', window: { startAt: day(50), endAt: day(29) } });
    const answer = await call();
    expect(pages(answer).sort()).toEqual(['/done', '/draft', '/unpushed']);
    expect(answer.observedPages).toBe(2);
  });

  it('does not measure other pages by a changed page', async () => {
    seed('/a', 55, 28, 10);
    seed('/a', 27, 0, 5);
    seed('/changed', 55, 28, 100);
    seed('/changed', 27, 0, 10);
    expect(pages(await call())).toEqual(['/changed']);
    change('/changed', { state: 'complete', targets: [`${SITE}/changed/`], window: { startAt: `${day(40)}T00:00:00Z`, endAt: `${day(19)}T00:00:00Z` } });
    expect(pages(await call())).toEqual(['/changed', '/a']);
  });

  it('uses every row, the limits of the settings, and only its own data', async () => {
    for (let i = 0; i < 100; i += 1) {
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
    seed('/steady', 55, 0, 100);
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
  });

  it('refuses other input', async () => {
    for (const input of [{ weeks: 0 }, { weeks: 1.5 }, { weeks: 27 }, { compareWith: 'x' }]) {
      await expect(call(input)).rejects.toThrow('must be');
    }
  });

  it('has a task that reviews and cannot edit, and is no evidence for an edit', async () => {
    const tool = seoPack.tools!.find(({ name }) => name === 'rankings_declines')!;
    expect(tool.readOnly).toBe(true);
    const task = seoPack.seedTasks!.find(({ slug }) => slug === 'review_declining_page')!;
    expect(task.allowedTools).toEqual(['seo.rankings_declines', 'seo.onpage_review', 'seo.onpage_ctr_gap', 'seo.onpage_link_candidates']);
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
