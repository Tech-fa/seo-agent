import type { PackChangeContext, PackJobContext, PackSummaryContext, PackToolContext } from '../src/core/sdk';
import { AgentsService } from '../src/core/agents/agents.service';
import { upsertSeedViews } from '../src/core/agents/seed-sync';
import { SqliteStore } from '../src/core/store/sqlite-store';
import { StoreService } from '../src/core/store/store.service';
import { executeViewQuery } from '../src/core/views/query-executor';
import seoPack from '../src/agents/seo';
import { computeBaseline } from '../src/agents/seo/evaluator/baseline';
import { clicksForPageQuery, topCompetingPage } from '../src/agents/seo/evaluator/competitors';
import { overviewWidgetQueries, seoOverviewSeedView } from '../src/agents/seo/evaluator/overview';
import { seoNewPageRankEvaluator, seoPageRankEvaluator } from '../src/agents/seo/evaluator/rank-evaluator';
import type { SeoChangeKind } from '../src/agents/seo/evaluator/types';
import { selectImportantUrls } from '../src/agents/seo/experience/important-urls';
import { computeSeoHeadline } from '../src/agents/seo/headline';
import { createGoogleSearchConsoleClient, pullSearchAnalytics } from '../src/agents/seo/search-console/pull';
import { newPageTools } from '../src/agents/seo/newpage/tools';
import { onpageTools } from '../src/agents/seo/onpage/tools';
import { addDays, formatIsoDate } from '../src/agents/seo/search-console/dates';
import { summarizeSearchConsoleRankings } from '../src/agents/seo/search-console/rankings-summary';
import { putPullState } from '../src/agents/seo/search-console/rankings-store';
import { runSearchConsoleJob } from '../src/agents/seo/search-console/sync';
import { getTotalsState, hiddenShare } from '../src/agents/seo/search-console/totals';
import { searchConsoleTools } from '../src/agents/seo/search-console/tools';
import type {
  SearchAnalyticsQueryRequest,
  SearchAnalyticsRow,
  SearchConsoleClient,
} from '../src/agents/seo/search-console/types';

const google = { analytics: jest.fn() };
jest.mock('googleapis', () => ({
  google: {
    searchconsole: () => ({
      sites: { list: async () => ({ data: { siteEntry: [{ siteUrl: 'sc-domain:acme.example' }] } }) },
      searchanalytics: { query: (params: unknown) => google.analytics(params) },
    }),
  },
}));

const SITE = 'sc-domain:acme.example';
const PAGE = 'https://acme.example/page';
const OTHER = 'https://acme.example/other';
// Data through 2026-12-20.
const NOW = new Date('2026-12-23T12:00:00');

const r = (keys: string[], clicks: number, impressions: number, position = 5): SearchAnalyticsRow => ({
  keys, clicks, impressions, ctr: 0, position,
});
const dates = (start: string, end: string): string[] => {
  const out: string[] = [];
  for (let t = Date.parse(start); t <= Date.parse(end); t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
};

type Numbers = [clicks: number, impressions: number, position?: number];
interface Google {
  queries: (date: string) => [page: string, query: string, ...Numbers][];
  pages: (date: string) => [page: string, ...Numbers][];
  site: (date: string) => Numbers | null;
}

describe('Search Console totals with hidden queries', () => {
  let store: StoreService;
  let requests: SearchAnalyticsQueryRequest[];

  const rowsFor = (data: Google, q: SearchAnalyticsQueryRequest): SearchAnalyticsRow[] =>
    dates(q.startDate, q.endDate).flatMap((date) => {
      switch (q.dimensions?.join() ?? 'page,query,date') {
        case 'page,query,date':
          return data.queries(date).map(([page, query, ...n]) => r([page, query, date], ...n));
        case 'page,date':
          return data.pages(date).map(([page, ...n]) => r([page, date], ...n));
        case 'date':
          return [data.site(date)].flatMap((n) => (n ? [r([date], ...n)] : []));
        default:
          throw new Error(`Unexpected ${q.dimensions}`);
      }
    });
  const pull = async (data: Google, now = NOW, siteUrl = SITE, instanceId = 'i'): Promise<void> => {
    requests = [];
    const client = {
      querySearchAnalytics: async (q: SearchAnalyticsQueryRequest) => {
        requests.push(q);
        return rowsFor(data, q).slice(q.startRow, q.startRow + q.rowLimit);
      },
    } as unknown as SearchConsoleClient;
    await pullSearchAnalytics(client, store, { instanceId, workspaceId: 'w', siteUrl, now });
  };
  const tool = async (input: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const ctx = { store, instanceId: 'i', workspaceId: 'w' } as unknown as PackToolContext;
    const query = searchConsoleTools.find(({ name }) => name === 'rankings_query')!;
    return (await query.handler(ctx, { startDate: '2026-12-01', endDate: '2026-12-10', ...input })) as Record<string, unknown>;
  };

  const run = async (name: string, input = {}): Promise<Record<string, unknown>> => {
    const ctx = { store, instanceId: 'i', workspaceId: 'w' } as unknown as PackToolContext;
    const found = [...onpageTools, ...newPageTools].find((candidate) => candidate.name === name)!;
    return (await found.handler(ctx, input)) as Record<string, unknown>;
  };
  const daysAgo = (days: number): string => formatIsoDate(addDays(new Date(), -days));
  const pullForToday = (data: Google): Promise<void> => pull(data, new Date());

  // Google names the query for 2 of 10 clicks on the page.
  const HIDDEN: Google = {
    queries: () => [[PAGE, 'roof', 2, 20, 4]],
    pages: () => [[PAGE, 10, 100, 8], [OTHER, 5, 80, 3]],
    site: () => [14, 150, 6],
  };

  // Google has figures up to this day only.
  const until = (last: string): Google => ({
    queries: (date) => (date <= last ? HIDDEN.queries(date) : []),
    pages: (date) => (date <= last ? HIDDEN.pages(date) : []),
    site: (date) => (date <= last ? HIDDEN.site(date) : null),
  });

  beforeEach(() => {
    store = new StoreService();
    store.attachForTests(new SqliteStore(':memory:'));
    store.put('instances', {
      id: 'i', workspaceId: 'w', kindId: 'seo', settings: {}, state: { status: 'idle' },
      profile: { domain: { value: 'acme.example' } },
    });
  });

  describe('the pull', () => {
    it('asks for 16 months of queries, pages and property totals', async () => {
      await pull(HIDDEN);
      expect(requests.map(({ dimensions, startDate, endDate }) => [dimensions, startDate, endDate])).toEqual([
        [undefined, '2025-08-23', '2026-12-20'],
        [['page', 'date'], '2025-08-23', '2026-12-20'],
        [['date'], '2025-08-23', '2026-12-20'],
      ]);
      expect(store.count('seo_page_totals', {})).toBe(2 * 485);
      expect(store.count('seo_site_totals', {})).toBe(485);
    });

    it('then asks from three days before the last day, and replaces those days', async () => {
      await pull(HIDDEN);
      await pull({ ...HIDDEN, site: () => [99, 100, 1] }, new Date('2026-12-24T12:00:00'));
      expect(requests.map(({ startDate, endDate }) => [startDate, endDate])).toEqual(
        Array.from({ length: 3 }, () => ['2026-12-17', '2026-12-21']),
      );
      expect(store.count('seo_site_totals', {})).toBe(486);
      expect(await tool({ startDate: '2026-12-16', endDate: '2026-12-21' })).toMatchObject({ clicks: 14 + 5 * 99 });
      expect(getTotalsState(store, 'i')).toMatchObject({ from: '2025-08-23', through: '2026-12-21' });
    });

    it('reads every page of a long answer', async () => {
      const many = Array.from({ length: 60 }, (_, i): [string, ...Numbers] => [`${PAGE}${i}`, 1, 1]);
      await pull({ ...HIDDEN, pages: () => many });
      const byPage = requests.filter(({ dimensions }) => dimensions?.length === 2);
      expect(byPage.map(({ startRow }) => startRow)).toEqual([0, 25_000]);
      expect(store.count('seo_page_totals', {})).toBe(60 * 485);
    });

    it.each(['pages', 'site'])('stores nothing when the totals of the %s fail', async (failing) => {
      await expect(pull({ ...HIDDEN, [failing]: () => { throw new Error('down'); } })).rejects.toThrow('down');
      expect(store.count('seo_rankings', {})).toBe(0);
      expect(store.count('seo_page_totals', {})).toBe(0);
      expect(getTotalsState(store, 'i')).toBeNull();
    });

    it('stores nothing when the totals cannot be saved', async () => {
      const circular: Record<string, unknown> = {};
      circular.self = circular;
      await expect(pull({ ...HIDDEN, site: () => [circular as unknown as number, 1] })).rejects.toThrow('circular');
      expect(store.count('seo_rankings', {})).toBe(0);
      expect(store.count('seo_page_totals', {})).toBe(0);
    });

    it('remembers the first day of the property it has now', async () => {
      await pull(HIDDEN, new Date('2026-06-23T12:00:00'));
      await pull(HIDDEN, NOW, 'https://new.example/');
      expect(getTotalsState(store, 'i')).toMatchObject({ from: '2025-08-23', property: 'https://new.example/' });
    });

    it('starts again for another property, and leaves other agents alone', async () => {
      await pull(HIDDEN, NOW, SITE, 'other');
      await pull(HIDDEN);
      await pull({ ...HIDDEN, pages: () => [[OTHER, 1, 1]], site: () => [1, 1] }, NOW, 'https://new.example/');
      expect(requests[1]!.startDate).toBe('2025-08-23');
      expect(store.count('seo_page_totals', { instanceId: 'i' })).toBe(485);
      expect(store.count('seo_page_totals', { instanceId: 'other' })).toBe(2 * 485);
      expect(store.count('seo_site_totals', { instanceId: 'other' })).toBe(485);
      expect(await tool({})).toMatchObject({ clicks: 10 });
    });

    it('asks again for the days for which Google was late', async () => {
      await pull({ ...HIDDEN, ...until('2026-12-10') });
      await pull(HIDDEN, new Date('2026-12-24T12:00:00'));
      expect(requests[2]).toMatchObject({ startDate: '2026-12-07', endDate: '2026-12-21' });
      expect(store.count('seo_site_totals', {})).toBe(486);
    });

    it('asks for 16 months again after an empty first answer', async () => {
      await pull({ ...HIDDEN, ...until('') });
      expect(getTotalsState(store, 'i')).toMatchObject({ through: null });
      await pull(HIDDEN, new Date('2026-12-26T12:00:00'));
      expect(requests[2]).toMatchObject({ startDate: '2025-08-26' });
      expect(getTotalsState(store, 'i')).toMatchObject({ from: '2025-08-26', through: '2026-12-23' });
      expect(await tool({})).toMatchObject({ clicks: 140, source: 'totals' });
    });

    it('uses the stored query rows as long as Google sent no totals', async () => {
      await pull({ ...HIDDEN, pages: () => [], site: () => null });
      expect(await tool({})).toMatchObject({ clicks: 20, source: 'queries' });
    });

    it('keeps the last day it knows after an empty answer', async () => {
      await pull(HIDDEN);
      await pull({ ...HIDDEN, ...until('') }, new Date('2026-12-24T12:00:00'));
      expect(getTotalsState(store, 'i')).toMatchObject({ from: '2025-08-23', through: '2026-12-20' });
    });

    it('sends the dimensions to Google', async () => {
      google.analytics.mockReset().mockResolvedValue({ data: {} });
      const connections = { getClient: async () => ({}), request: (fn: () => unknown) => fn() };
      const client = await createGoogleSearchConsoleClient(connections as never);
      const base = { siteUrl: SITE, startDate: 'a', endDate: 'b', startRow: 0, rowLimit: 1 };
      await client.querySearchAnalytics(base);
      await client.querySearchAnalytics({ ...base, dimensions: ['date'] });
      expect(google.analytics.mock.calls.map(([params]) => params.requestBody.dimensions)).toEqual([
        ['page', 'query', 'date'], ['date'],
      ]);
    });

    it('pulls again on the day of the update, and then once a day', async () => {
      const today = new Date();
      const day = [today.getFullYear(), today.getMonth() + 1, today.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
      putPullState(store, 'i', 'w', { property: SITE, lastPullLocalDay: day });
      google.analytics.mockReset().mockResolvedValue({ data: {} });
      const connections = { getClient: async () => ({}), request: (fn: () => unknown) => fn() };
      const ctx = { store, connections, instances: { get: () => null } } as unknown as PackJobContext;
      await runSearchConsoleJob(ctx);
      // The pull of the breakdowns comes after these, and asks for 90 days at most.
      const requested = google.analytics.mock.calls.map(([{ requestBody }]) => requestBody as SearchAnalyticsQueryRequest);
      const isMainPull = ({ startDate, endDate }: SearchAnalyticsQueryRequest): boolean =>
        Date.parse(endDate) - Date.parse(startDate) > 90 * 86_400_000;
      expect(requested.filter(isMainPull).map(({ dimensions }) => dimensions)).toEqual([
        ['page', 'query', 'date'], ['page', 'date'], ['date'],
      ]);
      await runSearchConsoleJob(ctx);
      expect(google.analytics).toHaveBeenCalledTimes(requested.length);
    });
  });

  describe('the numbers', () => {
    it('are the page and property totals from Google', async () => {
      await pull(HIDDEN);
      expect(await tool({ page: PAGE })).toMatchObject({
        clicks: 100, impressions: 1000, ctr: 0.1, position: 8, source: 'totals', visibleQueryClicks: 20, hiddenClickShare: 0.8,
      });
      // Not the 150 clicks and 1,800 impressions of the pages together.
      expect(await tool({})).toMatchObject({ clicks: 140, impressions: 1500, position: 6, source: 'totals', visibleQueryClicks: 20, hiddenClickShare: 0.857 });
      expect(computeSeoHeadline(store, 'i')).toMatchObject({
        value: 28 * 14, previousValue: 28 * 14, trend: 0,
      });
    });

    it.each([{ query: 'roof' }, { query: 'roof', page: PAGE }])('stay by query for %j', async (input) => {
      await pull({ ...HIDDEN, queries: () => [[PAGE, 'roof', 2, 20, 4], [PAGE, 'gutter', 3, 30, 9]] });
      const answer = await tool(input);
      expect(answer).toMatchObject({ clicks: 20, position: 4, source: 'queries' });
      expect(answer).not.toHaveProperty('hiddenClickShare');
      expect(answer.sourceNote).not.toContain('Too low');
    });

    it('do not depend on older rows of another agent', async () => {
      await pull(HIDDEN);
      store.put('seo_rankings', { workspaceId: 'w', instanceId: 'other', page: PAGE, query: 'old', date: '2025-08-22', clicks: 7, impressions: 9, position: 2 });
      expect(await tool({ startDate: '2025-08-22', endDate: '2025-08-23' })).toMatchObject({ clicks: 14, source: 'totals' });
    });

    it.each([{}, { page: PAGE }])('say so when only query rows are stored for a part of the period %j', async (input) => {
      await pull(HIDDEN);
      store.put('seo_rankings', { workspaceId: 'w', instanceId: 'i', page: PAGE, query: 'old', date: '2025-08-22', clicks: 7, impressions: 9, position: 2 });
      const range = { startDate: '2025-08-22', endDate: '2025-08-23' };
      expect(await tool({ ...range, ...input })).toMatchObject({ clicks: 9, source: 'queries', sourceNote: expect.stringContaining('Too low') });
      expect(await tool({ ...range, startDate: '2025-08-23' })).toMatchObject({ clicks: 14, source: 'totals' });
    });

    it('use every row of a busy page and site', async () => {
      // Only the days that are read, to keep the test quick.
      const rows = (date: string): number => (date >= '2026-11-01' ? 300 : 0);
      const busy: Google = {
        queries: (date) => Array.from({ length: rows(date) }, (_, i) => [i % 2 ? PAGE : OTHER, `query ${i}`, 1, 10]),
        pages: (date) => Array.from({ length: rows(date) }, (_, i) => [i ? `${OTHER}${i}` : PAGE, 2, 10]),
        site: () => [500, 3000],
      };
      await pull(busy);
      const range = { startDate: '2026-11-01', endDate: '2026-12-10' };
      expect(await tool(range)).toMatchObject({ clicks: 40 * 500, visibleQueryClicks: 40 * 300 });
      // 6,000 query rows of one page.
      const baseline = computeBaseline({ store, instanceId: 'i', page: PAGE, kind: 'page', commitAt: '2026-12-15T00:00:00Z' });
      expect(baseline).toMatchObject({ total: { clicks: 56 }, source: 'totals' });
      expect(baseline.queries).toHaveLength(150);
      expect(baseline.queries.every(({ clicks }) => clicks === 28)).toBe(true);
      store.delete('seo_pull_state', 'i:totals');
      expect(await tool(range)).toMatchObject({ clicks: 40 * 300, rowCount: 12_000, source: 'queries' });
      expect(await tool({ ...range, page: PAGE })).toMatchObject({ clicks: 40 * 150 });
      expect(computeSeoHeadline(store, 'i').value).toBe(28 * 300);
    });

    it('choose the important pages by all their impressions', async () => {
      const pages = Array.from({ length: 30 }, (_, i): [string, ...Numbers] => [`https://acme.example/${i}`, 0, i + 1]);
      await pull({ queries: () => [['https://acme.example/0', 'q', 0, 1]], pages: () => pages, site: () => [0, 1] });
      const urls = selectImportantUrls(store, 'i', 'acme.example', NOW);
      expect(urls).toHaveLength(21);
      expect(urls).toContain('https://acme.example/29');
      expect(urls).not.toContain('https://acme.example/0');
      store.delete('seo_pull_state', 'i:totals');
      expect(selectImportantUrls(store, 'i', 'acme.example', NOW)).toContain('https://acme.example/0');
    });

    it('are in the summary, with the share that has no query', async () => {
      jest.useFakeTimers({ now: new Date('2026-12-21T00:00:00Z'), doNotFake: ['nextTick', 'setImmediate'] });
      try {
        const ctx = { store, instanceId: 'i', workspaceId: 'w' } as unknown as PackSummaryContext;
        expect(await summarizeSearchConsoleRankings(ctx)).not.toContain('too low');
        await pull(HIDDEN, new Date('2026-12-23T12:00:00'));
        const text = await summarizeSearchConsoleRankings(ctx);
        expect(text).toMatch(/^Clicks \(28d\): \d+\. Google does not name the query for 86% of them\./);
        expect(text).toContain(`${PAGE} (280 clicks); ${OTHER} (140 clicks)`);
        // The same days as the headline.
        expect(text).toContain(`Clicks (28d): ${computeSeoHeadline(store, 'i').value}.`);
        store.delete('seo_pull_state', 'i:totals');
        const low = await summarizeSearchConsoleRankings(ctx);
        expect(low).toContain('too low');
        expect(low).toContain(`${PAGE} (56 clicks)`);
      } finally {
        jest.useRealTimers();
      }
    });

    describe('three days after the last day with figures', () => {
      const ctx = (): PackSummaryContext => ({ store, instanceId: 'i', workspaceId: 'w' }) as unknown as PackSummaryContext;
      const clicksPerDay = (clicks: (date: string) => number): Google => ({
        queries: (date) => [[PAGE, 'roof', clicks(date), 100]],
        pages: (date) => [[PAGE, clicks(date), 100]],
        site: (date) => [clicks(date), 100],
      });
      const pullAt = async (data: Google): Promise<void> => {
        await pull(data);
        putPullState(store, 'i', 'w', { property: SITE, dataThrough: '2026-12-20' });
      };

      beforeEach(() => {
        jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate'] });
      });
      afterEach(() => {
        jest.useRealTimers();
      });

      it('show no trend and no movers for the same clicks every day', async () => {
        await pullAt(clicksPerDay(() => 20));
        expect(computeSeoHeadline(store, 'i')).toMatchObject({ value: 560, previousValue: 560, trend: 0 });
        const text = await summarizeSearchConsoleRankings(ctx());
        expect(text).toContain('Clicks (28d): 560.');
        expect(text).toContain(`${PAGE} (560 clicks)`);
        expect(text).toContain('Movers: none yet');
        expect(text).toContain('Data through 2026-12-20');
      });

      it('show a real fall', async () => {
        await pullAt(clicksPerDay((date) => (date >= '2026-11-23' ? 10 : 20)));
        expect(computeSeoHeadline(store, 'i')).toMatchObject({ value: 280, previousValue: 560, trend: -50 });
        expect(await summarizeSearchConsoleRankings(ctx())).toContain(`Movers: ${PAGE} (-280 clicks vs prior 28d)`);
      });

      it('end on the last day Google has when it is later than usual', async () => {
        const steady = clicksPerDay(() => 20);
        const isThere = (date: string): boolean => date <= '2026-12-18';
        await pullAt({
          queries: (date) => (isThere(date) ? steady.queries(date) : []),
          pages: (date) => (isThere(date) ? steady.pages(date) : []),
          site: (date) => (isThere(date) ? steady.site(date) : null),
        });
        store.put('seo_pull_state', { id: 'i:dates', instanceId: 'i', first: '2026-09-21', last: '2026-12-18' });
        expect(computeSeoHeadline(store, 'i')).toMatchObject({ value: 560, previousValue: 560, trend: 0 });
        const text = await summarizeSearchConsoleRankings(ctx());
        expect(text).toContain('Movers: none yet');
        expect(text).toContain('Data through 2026-12-18');
      });
    });

    it('have no trend before the first pull', async () => {
      expect(computeSeoHeadline(store, 'i')).toMatchObject({ value: 0, previousValue: 0, trend: 0 });
      const ctx = { store, instanceId: 'i', workspaceId: 'w' } as unknown as PackSummaryContext;
      expect(await summarizeSearchConsoleRankings(ctx)).toBe('No Search Console data has been pulled yet.');
    });

    it('are the same in the list of important pages', async () => {
      await pullForToday(HIDDEN);
      const { urls } = await run('onpage_important_urls');
      // 28 days without the last three.
      expect(urls).toMatchObject([{ clicks: 25 * 10 }, { clicks: 25 * 5 }]);
    });

    it('leave tools about queries with every recent row', async () => {
      await pullForToday(HIDDEN);
      const find = jest.spyOn(store, 'find');
      await run('onpage_ctr_gap', { url: PAGE });
      await run('newpage_gaps');
      const reads = find.mock.calls.filter(([collection]) => collection === 'seo_rankings').map(([, query]) => query);
      expect(reads).toEqual([28, 90].map((days) => ({
        instanceId: 'i',
        filters: [
          { path: 'date', op: 'gte', value: daysAgo(days) },
          { path: 'date', op: 'lte', value: daysAgo(0) },
        ],
      })));
    });

    it('hiddenShare stays between 0 and 1', () => {
      expect([hiddenShare(0, 0), hiddenShare(10, 12), hiddenShare(10, 0), hiddenShare(3, 1)]).toEqual([0, 0, 1, 0.667]);
    });

    it('replace the overview of an existing installation', () => {
      upsertSeedViews(store, 'seo', [{ ...seoOverviewSeedView, seedVersion: 1, title: 'Before the update' }]);
      new AgentsService(store).registerPackForTests(seoPack);
      expect(store.find('views').map(({ title }) => title)).not.toContain('Before the update');
    });

    it('fill the overview, however many rows there are', async () => {
      const agents = new AgentsService(store);
      agents.registerPackForTests(seoPack);
      await pull(HIDDEN);
      for (let i = 0; i < 5100; i += 1) {
        store.put('seo_analytics', { workspaceId: 'w', instanceId: 'i', date: '2026-12-01', path: `/${i}`, keyEventsTotal: 1 });
      }
      const series = overviewWidgetQueries(seoOverviewSeedView).map((query) =>
        executeViewQuery(store, { workspaceId: 'w', instanceId: 'i', kindId: 'seo', agents, query: query as never }),
      );
      expect(series[0]).toHaveLength(485);
      expect(series.slice(0, 3).map((rows) => rows[484])).toEqual([
        { date: '2026-12-20', clicks: 14 }, { date: '2026-12-20', impressions: 150 }, { date: '2026-12-20', position: 6 },
      ]);
      expect(series[3]).toEqual([{ date: '2026-12-01', keyEvents: 5100 }]);
    });
  });

  describe('the verdict', () => {
    const COMMIT = '2026-11-01T00:00:00Z';
    // Baseline 4 to 31 October, window 8 to 28 November.
    const after = (date: string): boolean => date >= '2026-11-01';
    const judge = async (kind: SeoChangeKind = 'page', page = PAGE) => {
      const baseline = computeBaseline({ store, instanceId: 'i', page, kind, commitAt: COMMIT });
      const change = {
        targets: [page], baseline,
        window: { startAt: '2026-11-08T00:00:00.000Z', endAt: '2026-11-28T23:59:59.999Z' },
      };
      const evaluator = kind === 'page' ? seoPageRankEvaluator : seoNewPageRankEvaluator;
      const outcome = await evaluator.verdict({ store, instanceId: 'i', workspaceId: 'w', changeId: 'c', change } as unknown as PackChangeContext);
      return outcome as {
        verdict: string;
        evidence: Record<'before' | 'after', Record<string, unknown>> & { dailySeries: { clicks: number }[] };
      };
    };

    it('sees a loss that is only in hidden queries', async () => {
      const lost: Google = {
        queries: () => [[PAGE, 'roof', 2, 20], [OTHER, 'gutter', 2, 20]],
        pages: (date) => [[PAGE, after(date) ? 3 : 10, 100], [OTHER, 10, 100]],
        site: () => [20, 200],
      };
      await pull(lost);
      const { verdict, evidence } = await judge();
      expect(verdict).toBe('revert');
      expect(evidence.before).toMatchObject({
        total: { clicks: 280, impressions: 2800, position: 5 }, control: { clicks: 280 },
        source: { page: 'totals', control: 'totals' }, hiddenClickShare: 0.8,
      });
      expect(evidence.after).toMatchObject({ total: { clicks: 63 }, control: { clicks: 210 }, hiddenClickShare: 0.333 });
      expect(evidence.dailySeries[0]).toMatchObject({ clicks: 10 });
    });

    it('counts queries that are new since the baseline as visible', async () => {
      await pull({
        queries: (date) => [[PAGE, after(date) ? 'new' : 'roof', 10, 100]],
        pages: () => [[PAGE, 10, 100]],
        site: () => [10, 100],
      });
      const { evidence } = await judge();
      expect(evidence.after).toMatchObject({ hiddenClickShare: 0 });
    });

    it('looks for the competing page and its clicks by the query', async () => {
      await pull({ ...HIDDEN, queries: () => [[OTHER, 'roof', 1, 20], [OTHER, 'gutter', 5, 50], ['https://acme.example/c', 'gutter', 5, 90]] });
      const period = { store, instanceId: 'i', query: 'roof', start: '2026-10-01', end: '2026-10-02' };
      expect(topCompetingPage({ ...period, excludePage: PAGE })).toBe(OTHER);
      expect(clicksForPageQuery({ ...period, page: OTHER })).toBe(2);
      expect(clicksForPageQuery({ ...period, page: PAGE })).toBe(0);
    });

    it('does not revert when Google only names fewer queries', async () => {
      await pull({
        queries: (date) => (after(date) ? [[OTHER, 'gutter', 2, 20]] : [[PAGE, 'roof', 8, 80], [OTHER, 'gutter', 2, 20]]),
        pages: () => [[PAGE, 10, 100], [OTHER, 10, 100]],
        site: () => [20, 200],
      });
      expect((await judge()).verdict).toBe('keep');
    });

    it('uses query rows for baseline and window alike when the baseline has no totals', async () => {
      await pull({
        queries: () => [[PAGE, 'roof', 4, 40], [PAGE, 'untracked', 1, 0], [OTHER, 'gutter', 4, 40]],
        pages: () => [[PAGE, 100, 1000], [OTHER, 100, 1000]],
        site: () => [200, 2000],
      });
      // As if the totals began in the middle of the baseline.
      const state = store.get('seo_pull_state', 'i:totals')!;
      store.put('seo_pull_state', { ...state, from: '2026-10-20' });
      const { verdict, evidence } = await judge();
      expect(verdict).toBe('keep');
      const source = { page: 'queries', control: 'queries' };
      expect(evidence.before).toMatchObject({ source, total: { clicks: 28 * 4 }, control: { clicks: 28 * 4 } });
      expect(evidence.after).toMatchObject({ source, total: { clicks: 21 * 4 }, control: { clicks: 21 * 4 } });
      expect(evidence.before.hiddenClickShare).toBeUndefined();
      expect(evidence.dailySeries[0]).toMatchObject({ clicks: 5 });
      expect(computeBaseline({ store, instanceId: 'i', page: PAGE, kind: 'page', commitAt: COMMIT })).toMatchObject({
        source: 'queries', total: { clicks: 28 * 4 },
      });
    });

    it('judges a change that was already observed before there were totals', async () => {
      const data: Google = {
        queries: () => [[PAGE, 'roof', 2, 20], [OTHER, 'gutter', 2, 20]],
        pages: () => [[PAGE, 10, 100], [OTHER, 10, 100]],
        site: () => [20, 200],
      };
      await pull(data);
      store.delete('seo_pull_state', 'i:totals');
      const stored = computeBaseline({ store, instanceId: 'i', page: PAGE, kind: 'page', commitAt: COMMIT });
      expect(stored).toMatchObject({ source: 'queries', total: { clicks: 56 } });
      await pull(data);
      const { evidence } = await judge();
      expect(evidence.before).toMatchObject({ total: { clicks: 280 }, source: { page: 'totals' } });
      expect(evidence.after).toMatchObject({ total: { clicks: 210 } });
    });

    it('compares a new page with other pages by query', async () => {
      // The new page takes the query from the other page, whose hidden clicks do not change.
      await pull({
        queries: (date) => [[PAGE, 'roof', 1, 20], [OTHER, 'roof', after(date) ? 2 : 10, 40], ['https://acme.example/c', 'x', 5, 50]],
        pages: () => [[PAGE, 5, 100], [OTHER, 50, 400], ['https://acme.example/c', 5, 50]],
        site: () => [60, 500],
      });
      const { verdict, evidence } = await judge('newPage');
      expect(evidence.before).toMatchObject({ source: { page: 'totals', control: 'queries' }, control: { clicks: 28 * 15 } });
      expect(evidence.after).toMatchObject({ total: { impressions: 2100 }, control: { clicks: 21 * 7 } });
      expect(verdict).toBe('keep');
    });
  });
});
