import type { PackJobContext, PackToolContext } from '../src/core/sdk';
import { SqliteStore } from '../src/core/store/sqlite-store';
import { StoreService } from '../src/core/store/store.service';
import {
  BREAKDOWN_KINDS,
  getBreakdownState,
  getDataDates,
  loadDays,
  pullSearchBreakdowns,
  SEO_SEARCH_BREAKDOWNS_COLLECTION,
} from '../src/agents/seo/search-console/breakdowns';
import { createGoogleSearchConsoleClient } from '../src/agents/seo/search-console/pull';
import { putPullState } from '../src/agents/seo/search-console/rankings-store';
import { searchReportTools } from '../src/agents/seo/search-console/report-tools';
import { runSearchConsoleJob } from '../src/agents/seo/search-console/sync';
import type {
  SearchAnalyticsQueryRequest,
  SearchAnalyticsRow,
  SearchConsoleClient,
} from '../src/agents/seo/search-console/types';

const google = { analytics: jest.fn(), sites: jest.fn() };
jest.mock('googleapis', () => ({
  google: {
    searchconsole: () => ({
      sites: { list: () => google.sites() },
      searchanalytics: { query: (params: unknown) => google.analytics(params) },
    }),
  },
}));

const SITE = 'sc-domain:acme.example';
const HOME = 'https://acme.example/';
const THROUGH = '2026-12-20';

type Answer = (request: SearchAnalyticsQueryRequest) => SearchAnalyticsRow[];
const r = (keys: string[], clicks: number, impressions: number, position = 5): SearchAnalyticsRow => ({
  keys, clicks, impressions, ctr: 0, position,
});

const FULL: Answer = ({ dimensions, searchType, searchAppearance }) => {
  if (searchAppearance) {
    return ['a', 'b', 'c', 'd'].map((name) => r([HOME + name], 1, 10));
  }
  if (searchType === 'image') {
    return [r([`${HOME}photo`], 3, 90)];
  }
  switch (dimensions?.join()) {
    case 'date':
      return [r(['2026-12-01'], 1, 1), r([THROUGH], 1, 1), r(['2026-09-21'], 1, 1)];
    case 'page,device':
      return [r([HOME, 'MOBILE'], 6, 60), r([HOME, 'DESKTOP'], 8, 50), r([HOME, 'TABLET'], 1, 5)];
    case 'country':
      return [r(['usa'], 5, 50), r(['can'], 10, 60)];
    case 'searchAppearance':
      return [r(['REVIEW_SNIPPET'], 2, 20)];
    default:
      return [r([HOME, 'acme', '2026-12-01'], 1, 1)];
  }
};

describe('Search Console breakdowns and reports', () => {
  let store: StoreService;
  let requests: SearchAnalyticsQueryRequest[];

  const pull = async (answer: Answer, dataThrough = THROUGH, siteUrl = SITE): Promise<void> => {
    requests = [];
    const client = {
      querySearchAnalytics: async (request: SearchAnalyticsQueryRequest) => {
        requests.push(request);
        return answer(request);
      },
    } as unknown as SearchConsoleClient;
    await pullSearchBreakdowns({ client, store, instanceId: 'i', workspaceId: 'w', siteUrl, dataThrough });
  };
  const run = async (name: string, input: Record<string, unknown> = {}): Promise<Record<string, unknown>> => {
    const ctx = { store, instanceId: 'i', workspaceId: 'w' } as unknown as PackToolContext;
    const answer = await searchReportTools.find((tool) => tool.name === name)!.handler(ctx, input);
    expect(JSON.stringify(answer).length).toBeLessThanOrEqual(1900);
    return answer as Record<string, unknown>;
  };
  const day = (kind: (typeof BREAKDOWN_KINDS)[number], from: string, to = from): ReturnType<typeof loadDays> =>
    loadDays(store, 'i', kind, from, to);
  const ranking = (query: string, date: string, clicks: number, impressions = 10, position = 5): void => {
    store.put('seo_rankings', { workspaceId: 'w', instanceId: 'i', page: HOME, query, date, clicks, impressions, position });
  };

  beforeEach(() => {
    store = new StoreService();
    store.attachForTests(new SqliteStore(':memory:'));
    store.put('instances', { id: 'i', workspaceId: 'w', kindId: 'seo', settings: {}, state: { status: 'idle' } });
  });

  describe('the pull', () => {
    it('asks for each breakdown, one day at a time, for 56 days at first', async () => {
      await pull(FULL);
      const asked = (kind: string): SearchAnalyticsQueryRequest[] =>
        requests.filter((q) => `${q.searchType} ${q.dimensions?.join()} ${q.searchAppearance ?? ''}`.trim() === kind);
      for (const kind of ['web page,device', 'web country', 'web searchAppearance', 'image page']) {
        expect(asked(kind)).toHaveLength(56);
        expect(asked(kind).every((q) => q.startDate === q.endDate && q.siteUrl === SITE)).toBe(true);
        expect([asked(kind)[0]!.startDate, asked(kind)[55]!.startDate]).toEqual(['2026-10-26', THROUGH]);
      }
      expect(asked('web page REVIEW_SNIPPET')).toEqual([
        expect.objectContaining({ startDate: '2026-11-23', endDate: THROUGH, rowLimit: 100 }),
      ]);
      expect(requests).toHaveLength(1 + 4 * 56 + 1);
      expect(requests[0]).toMatchObject({ dimensions: ['date'], startDate: '2026-09-21', endDate: THROUGH });
      expect(getDataDates(store, 'i')).toEqual({ first: '2026-09-21', last: THROUGH });
      expect(day('device', THROUGH).rows[0]).toEqual({ page: HOME, group: 'MOBILE', clicks: 6, impressions: 60, position: 5 });
      expect(day('image', THROUGH).rows).toEqual([{ page: `${HOME}photo`, clicks: 3, impressions: 90, position: 5 }]);
    });

    it('then asks only for new days and the three before them, and replaces those', async () => {
      await pull(FULL);
      await pull(
        (q) => {
          const [dimension] = q.dimensions ?? [];
          return dimension === 'country' ? [r(['can'], 99, 100)] : dimension === 'date' ? [r(['2026-12-21'], 1, 1)] : FULL(q);
        },
        '2026-12-21',
      );
      expect(requests).toHaveLength(1 + 4 * 5 + 1);
      expect(requests[1]!.startDate).toBe('2026-12-17');
      expect(day('country', '2026-12-17').rows[0]!.clicks).toBe(99);
      expect(day('country', '2026-12-16').rows[0]!.clicks).toBe(5);
      expect(day('country', '2026-12-01', '2026-12-31').days).toBe(21);
    });

    it('never asks for more than 56 days, and forgets days after 90', async () => {
      await pull(FULL);
      await pull(FULL, '2027-03-01');
      expect(requests).toHaveLength(1 + 4 * 56 + 1);
      expect(day('device', '2026-01-01', '2026-11-30').days).toBe(0);
      expect(day('device', '2026-12-01').days).toBe(1);
    });

    it('reads a second page of rows, and no third', async () => {
      const many = Array.from({ length: 25_000 }, () => r(['can'], 1, 1));
      await pull((q) => (q.dimensions?.[0] === 'country' && q.startDate === THROUGH ? many : []));
      const country = requests.filter((q) => q.dimensions?.[0] === 'country' && q.startDate === THROUGH);
      expect(country.map(({ startRow }) => startRow)).toEqual([0, 25_000]);
      expect(day('country', THROUGH).rows).toHaveLength(50_000);
    });

    it('goes on with the others when one fails, and later where it stopped', async () => {
      await pull((q) => {
        if (q.dimensions?.[0] === 'country' && q.startDate === '2026-12-10') {
          throw new Error(`Broken ${'x'.repeat(500)}`);
        }
        return FULL(q);
      });
      expect(getBreakdownState(store, 'i', 'country').dataThrough).toBe('2026-12-09');
      expect(getBreakdownState(store, 'i', 'country').error).toHaveLength(200);
      for (const kind of ['device', 'image', 'appearance'] as const) {
        expect(getBreakdownState(store, 'i', kind)).toEqual({ dataThrough: THROUGH, error: null });
      }
      expect(await run('search_countries')).toMatchObject({
        dataThrough: '2026-12-09',
        lastPullFailed: expect.stringContaining('Broken'),
      });
      await pull(FULL);
      expect(requests.filter((q) => q.dimensions?.[0] === 'country')[0]!.startDate).toBe('2026-12-06');
      expect(getBreakdownState(store, 'i', 'country')).toEqual({ dataThrough: THROUGH, error: null });
    });

    it('keeps the newest day when a pull of the days before fails', async () => {
      await pull(FULL);
      await pull((q) => {
        if (q.startDate === '2026-12-18') {
          throw new Error('down');
        }
        return FULL(q);
      }, '2026-12-21');
      expect(getBreakdownState(store, 'i', 'device').dataThrough).toBe(THROUGH);
    });

    it('starts again for another property', async () => {
      await pull(FULL);
      await pull(FULL, THROUGH, 'https://new.example/');
      expect(requests).toHaveLength(1 + 4 * 56 + 1);
      for (const kind of BREAKDOWN_KINDS) {
        expect(day(kind, '2026-01-01', '2026-12-31').days).toBe(56);
      }
    });

    it('keeps nothing of the old property when the new one fails', async () => {
      await pull(FULL);
      await pull(() => {
        throw new Error('no access');
      }, THROUGH, 'https://new.example/');
      expect(store.find(SEO_SEARCH_BREAKDOWNS_COLLECTION, {})).toEqual([]);
      expect(getBreakdownState(store, 'i', 'device')).toEqual({ dataThrough: null, error: 'no access' });
      expect(getDataDates(store, 'i')).toEqual({ first: null, last: null });
      expect(requests).toHaveLength(1);
    });

    it('stops asking when the quota is used up, and tells every tool', async () => {
      await pull(FULL);
      for (const error of [Object.assign(new Error('slow down'), { status: 429 }), new Error('Quota exceeded')]) {
        await pull((q) => {
          if (q.dimensions?.[0] === 'page') {
            throw error;
          }
          return FULL(q);
        }, '2026-12-21');
        expect(requests).toHaveLength(2);
        for (const kind of BREAKDOWN_KINDS) {
          expect(getBreakdownState(store, 'i', kind)).toEqual({ dataThrough: THROUGH, error: error.message });
        }
      }
    });

    it('knows how far it came when the app stops halfway', async () => {
      const seen: (string | null)[] = [];
      await pull((q) => {
        if (q.dimensions?.[0] === 'country') {
          seen.push(getBreakdownState(store, 'i', 'country').dataThrough);
        }
        return FULL(q);
      });
      expect(seen.slice(0, 3)).toEqual([null, '2026-10-26', '2026-10-27']);
    });

    it('asks for the pages of the 20 features seen most', async () => {
      const types = Array.from({ length: 25 }, (_, i) => r([`TYPE_${i}`], 0, i + 1));
      await pull((q) => (q.dimensions?.[0] === 'searchAppearance' ? types : []));
      expect(requests.flatMap((q) => q.searchAppearance ?? [])).toEqual(
        Array.from({ length: 20 }, (_, i) => `TYPE_${24 - i}`),
      );
    });

    it('keeps the days of two agents apart', async () => {
      await pull(FULL);
      const client = { querySearchAnalytics: async () => [] } as unknown as SearchConsoleClient;
      await pullSearchBreakdowns({ client, store, instanceId: 'other', workspaceId: 'w', siteUrl: 'x', dataThrough: THROUGH });
      expect(day('device', THROUGH)).toMatchObject({ days: 1, rows: [{}, {}, {}] });
      await pullSearchBreakdowns({ client, store, instanceId: 'other', workspaceId: 'w', siteUrl: 'x', dataThrough: '2027-06-01' });
      expect(day('device', THROUGH).days).toBe(1);
    });
  });

  describe('the tools', () => {
    it.each(searchReportTools.map((tool) => [tool.name]))('%s is read-only and says when there is no data', async (name) => {
      expect(searchReportTools.find((tool) => tool.name === name)).toMatchObject({ readOnly: true, shareable: true });
      store.patch('instances', 'i', { settings: { brandWords: ['Acme'] } });
      const answer = await run(name);
      expect(JSON.stringify(answer)).toMatch(/No Search Console data has been pulled yet|No inspection/);
      expect(answer).not.toHaveProperty('comparison');
      expect(answer).not.toHaveProperty('current');
    });

    it('reads only the data of its own agent', async () => {
      putPullState(store, 'i', 'w', { property: SITE, dataThrough: THROUGH });
      const other = { workspaceId: 'w', instanceId: 'other', page: HOME, url: HOME };
      store.put('seo_rankings', { ...other, query: 'q', date: THROUGH, clicks: 0, impressions: 900, position: 5 });
      store.put('seo_index_state', {
        ...other, siteUrl: SITE, inspectedAt: '2026-12-01',
        inspection: { inspectionResult: { indexStatusResult: { googleCanonical: `${HOME}x` } } },
      });
      expect((await run('search_close_to_top')).total).toBe(0);
      expect((await run('search_canonicals')).total).toBe(0);
      store.patch('seo_index_state', store.find('seo_index_state', {})[0]!.id, { siteUrl: 'https://old.example/' });
      const doc = store.find('seo_index_state', {})[0]!;
      store.put('seo_index_state', { ...doc, instanceId: 'i' });
      expect((await run('search_canonicals')).total).toBe(0);
      store.put('seo_index_state', { ...doc, instanceId: 'i', siteUrl: SITE });
      expect((await run('search_canonicals')).total).toBe(1);
    });

    it('gives one row even when it is very long', async () => {
      const long = `${HOME}${'x'.repeat(3000)}`;
      await pull((q) => (q.searchType === 'image' ? [r([long], 2, 9), r([HOME], 1, 9)] : []));
      const ctx = { store, instanceId: 'i', workspaceId: 'w' } as unknown as PackToolContext;
      const images = searchReportTools.find((tool) => tool.name === 'search_images')!;
      expect(await images.handler(ctx, {})).toMatchObject({ pages: [{ page: long }], nextOffset: 1 });
      expect(JSON.stringify(await images.handler(ctx, {})).slice(0, 2000)).toContain('"nextOffset":1');
    });

    it.each(['search_devices', 'search_countries', 'search_appearance', 'search_images'])(
      '%s says when Google has none',
      async (name) => {
        await pull(() => []);
        expect(await run(name)).toMatchObject({
          dataThrough: THROUGH,
          freshnessNote: expect.stringContaining(THROUGH),
          note: 'Google has no data of this kind for the period.',
          total: 0,
        });
        expect(await run(name)).not.toHaveProperty('comparison');
      },
    );

    it('search_devices adds up each device', async () => {
      await pull(FULL);
      const answer = await run('search_devices');
      expect(answer).toMatchObject({
        startDate: '2026-11-23',
        endDate: THROUGH,
        devices: [
          { key: 'DESKTOP', clicks: 224, impressions: 1400, ctr: 0.16, position: 5 },
          { key: 'MOBILE', clicks: 168 },
          { key: 'TABLET', clicks: 28 },
        ],
        pagesCompared: 1,
        comparison: 'Too little data to compare pages on mobile and desktop.',
        weakOnMobile: [],
      });
      expect(answer).not.toHaveProperty('daysWithData');
    });

    it('search_devices lists a page that is weak on mobile', async () => {
      await pull((q) => q.dimensions?.[0] === 'date' ? [r(['a page'], 1, 1)] : ['a', 'b', 'c'].flatMap((name) => [
        r([HOME + name, 'MOBILE'], 5, 60, name === 'c' ? 12 : 5),
        r([HOME + name, 'DESKTOP'], 5, 60, 5),
      ]));
      expect(await run('search_devices')).toMatchObject({
        pagesCompared: 3,
        weakOnMobile: [{ page: `${HOME}c`, mobilePosition: 12, reasons: ['position'] }],
      });
    });

    it('search_countries compares both periods', async () => {
      await pull((q) => (q.startDate < '2026-11-23' && q.dimensions?.[0] === 'country' ? [r(['can'], 1, 10)] : FULL(q)));
      expect(await run('search_countries')).toMatchObject({
        clicks: 420,
        countries: [
          { country: 'can', clicks: 280, shareOfClicks: 0.667, previousClicks: 28 },
          { country: 'usa', clicks: 140, previousClicks: 0 },
        ],
      });
    });

    it('does not compare periods with missing days', async () => {
      await pull(FULL);
      store.delete(SEO_SEARCH_BREAKDOWNS_COLLECTION, 'i:country:2026-11-01');
      store.delete(SEO_SEARCH_BREAKDOWNS_COLLECTION, 'i:appearance:2026-12-01');
      expect(((await run('search_countries')).countries as object[])[0]).not.toHaveProperty('previousClicks');
      const appearance = await run('search_appearance');
      expect(appearance.daysWithData).toBe(27);
      expect((appearance.features as object[])[0]).not.toHaveProperty('previousClicks');
    });

    it('search_appearance names pages', async () => {
      await pull(FULL);
      expect((await run('search_appearance')).features).toEqual([
        { type: 'REVIEW_SNIPPET', clicks: 56, impressions: 560, previousClicks: 56, previousImpressions: 560, pages: ['a', 'b', 'c'].map((name) => HOME + name) },
      ]);
    });

    it('search_images keeps image results apart', async () => {
      await pull(FULL);
      expect(await run('search_images')).toMatchObject({
        imageSearch: { clicks: 84 },
        pages: [{ page: `${HOME}photo`, clicks: 84, impressions: 2520 }],
      });
    });

    it('search_brand_split needs brand words', async () => {
      putPullState(store, 'i', 'w', { property: SITE, dataThrough: THROUGH });
      expect((await run('search_brand_split')).note).toContain('brandWords');
    });

    it('search_brand_split compares brand and non-brand', async () => {
      store.patch('instances', 'i', { settings: { brandWords: ['Acme'] } });
      putPullState(store, 'i', 'w', { property: SITE, dataThrough: THROUGH });
      ranking('acme', THROUGH, 100);
      ranking('roof repair', '2026-11-23', 60);
      ranking('roof repair', '2026-11-22', 40);
      ranking('roof repair', '2026-10-25', 1000);
      ranking('roof repair', '2026-12-21', 1000);
      const before = await run('search_brand_split');
      expect(before).toMatchObject({
        comparison: expect.stringContaining('no comparison'),
        current: { brand: { clicks: 100 }, nonBrand: { clicks: 60 }, daysWithData: 2 },
        previous: { brand: { clicks: 0 }, nonBrand: { clicks: 40 }, startDate: '2026-10-26', endDate: '2026-11-22' },
      });
      expect(before).not.toHaveProperty('nonBrandTrend');
      expect(before.current).not.toHaveProperty('hiddenQueryClicks');
      await pull(FULL);
      // 28 days with 15 clicks.
      expect(await run('search_brand_split')).toMatchObject({
        nonBrandTrend: { direction: 'no clear change' },
        current: { hiddenQueryClicks: 260 },
      });
      ranking('roof repair cost', THROUGH, 40);
      expect(await run('search_brand_split')).toMatchObject({ nonBrandTrend: { direction: 'up', changePercent: 150 } });
      ranking('acme', THROUGH, 900);
      expect(await run('search_brand_split')).toMatchObject({ current: { hiddenQueryClicks: 0 } });
    });

    it('compares only when Google has data from the start of the earlier period', async () => {
      const since = (first: string): Answer => (q) =>
        q.dimensions?.join() === 'date' ? [r([first], 1, 1), r([THROUGH], 1, 1)] : FULL(q);
      store.patch('instances', 'i', { settings: { brandWords: ['Acme'] } });
      putPullState(store, 'i', 'w', { property: SITE, dataThrough: THROUGH });
      await pull(since('2026-10-27'));
      for (const name of ['search_countries', 'search_appearance', 'search_brand_split']) {
        expect(await run(name)).toMatchObject({ comparison: expect.stringContaining('no comparison') });
      }
      await pull(since('2026-10-26'));
      for (const name of ['search_countries', 'search_appearance', 'search_brand_split']) {
        expect(await run(name)).not.toHaveProperty('comparison');
      }
    });

    it('ends the periods on the last day Google has, when it is late', async () => {
      const until = (last: string): Answer => (q) => (q.dimensions?.join() === 'date' ? [r([last], 1, 1)] : FULL(q));
      putPullState(store, 'i', 'w', { property: SITE, dataThrough: THROUGH });
      await pull(until('2026-12-17'));
      expect(day('country', '2026-12-18').days).toBe(0);
      for (const name of ['search_countries', 'search_close_to_top']) {
        expect(await run(name)).toMatchObject({ dataThrough: '2026-12-17', endDate: '2026-12-17' });
      }
      // A longer gap is a site without traffic.
      await pull(until('2026-12-16'));
      expect((await run('search_countries')).dataThrough).toBe(THROUGH);
    });

    it('search_close_to_top reads the last 28 days and can be paged', async () => {
      store.patch('instances', 'i', { settings: { brandWords: ['Acme'] } });
      putPullState(store, 'i', 'w', { property: SITE, dataThrough: THROUGH });
      ranking('too old', '2026-11-22', 0, 5000);
      for (let i = 0; i < 40; i += 1) {
        ranking(`acme query number ${i}`, '2026-11-23', 0, 1000 - i);
      }
      const seen: string[] = [];
      let offset: number | undefined = 0;
      while (offset !== undefined) {
        const answer = await run('search_close_to_top', { offset });
        expect(answer).toMatchObject({ total: 40, dataThrough: THROUGH });
        seen.push(...(answer.queries as { query: string }[]).map(({ query }) => query));
        offset = answer.nextOffset as number | undefined;
      }
      expect(seen).toEqual(Array.from({ length: 40 }, (_, i) => `acme query number ${i}`));
      expect(((await run('search_close_to_top', { limit: 1 })).queries as object[])).toMatchObject([{ isBrand: true }]);
    });

    it('search_canonicals reads the stored inspections', async () => {
      store.put('seo_index_state', {
        workspaceId: 'w', instanceId: 'i', url: HOME, siteUrl: SITE, inspectedAt: '2026-12-01T00:00:00Z',
        inspection: { inspectionResult: { indexStatusResult: { userCanonical: HOME, googleCanonical: `${HOME}x` } } },
      });
      expect(await run('search_canonicals')).toMatchObject({
        pagesInspected: 1,
        differences: [{ url: HOME, declared: HOME, chosenByGoogle: `${HOME}x`, inspectedAt: '2026-12-01T00:00:00Z' }],
      });
    });
  });

  describe('the daily job and Google', () => {
    const connections = { getClient: async () => ({}), request: (fn: () => unknown) => fn() };
    interface RequestBody { dimensions: string[]; startDate: string; endDate: string }
    /** A first main pull asks for 16 months, a breakdown for 90 days at most. */
    const isMainPull = ({ startDate, endDate }: RequestBody): boolean =>
      Date.parse(endDate) - Date.parse(startDate) > 90 * 86_400_000;

    it('stores the main pull even when every breakdown fails', async () => {
      store.patch('instances', 'i', { profile: { domain: { value: 'acme.example' } } });
      google.sites.mockResolvedValue({ data: { siteEntry: [{ siteUrl: SITE }] } });
      google.analytics.mockImplementation(async ({ requestBody }: { requestBody: RequestBody }) => {
        if (requestBody.dimensions.includes('query')) {
          return { data: { rows: [{ keys: [HOME, 'roof', '2026-12-01'], clicks: 7 }] } };
        }
        if (isMainPull(requestBody)) {
          return { data: {} };
        }
        throw new Error('down');
      });
      const instances = { get: () => null, transitionState: jest.fn() };
      await runSearchConsoleJob({ store, connections, instances } as unknown as PackJobContext);
      expect(store.find('seo_rankings', {})).toMatchObject([{ query: 'roof', clicks: 7 }]);
      expect(store.get('seo_pull_state', 'i')).toMatchObject({ property: SITE });
      for (const kind of BREAKDOWN_KINDS) {
        expect(getBreakdownState(store, 'i', kind)).toEqual({ dataThrough: null, error: 'down' });
      }
      expect(await run('search_images')).toMatchObject({ dataThrough: null, lastPullFailed: 'down' });
    });

    it('pulls the breakdowns after every main pull, also when a later one fails', async () => {
      const profile = { domain: { value: 'acme.example' } };
      store.patch('instances', 'i', { profile });
      const seo = { workspaceId: 'w', kindId: 'seo', profile, state: { status: 'idle' } };
      store.put('instances', { ...seo, id: 'j', settings: { searchConsoleProperty: 'https://two.example/' } });
      store.put('instances', { ...seo, id: 'k', settings: { searchConsoleProperty: 'https://three.example/' } });
      google.sites.mockResolvedValue({ data: { siteEntry: [{ siteUrl: SITE }] } });
      const order: string[] = [];
      google.analytics.mockImplementation(async ({ siteUrl, requestBody }: { siteUrl: string; requestBody: RequestBody }) => {
        const main = isMainPull(requestBody);
        const step = `${main ? 'main' : 'breakdowns'} ${siteUrl}`;
        if (order[order.length - 1] !== step) {
          order.push(step);
        }
        if (main && siteUrl === 'https://three.example/') {
          throw new Error('down');
        }
        return { data: {} };
      });
      const instances = { get: () => null, transitionState: jest.fn() };
      await expect(
        runSearchConsoleJob({ store, connections, instances } as unknown as PackJobContext),
      ).rejects.toThrow('down');
      expect(order).toEqual([
        `main ${SITE}`,
        'main https://two.example/',
        'main https://three.example/',
        `breakdowns ${SITE}`,
        'breakdowns https://two.example/',
      ]);
    });

    it('sends the request Google expects', async () => {
      google.analytics.mockReset().mockResolvedValue({ data: {} });
      const client = await createGoogleSearchConsoleClient(connections as never);
      const base = { siteUrl: SITE, startDate: THROUGH, endDate: THROUGH, startRow: 0, rowLimit: 100 };
      expect(await client.querySearchAnalytics(base)).toEqual([]);
      await client.querySearchAnalytics({ ...base, dimensions: ['page'], searchType: 'image', searchAppearance: 'FAQ' });
      expect(google.analytics.mock.calls.map(([params]) => params.requestBody)).toEqual([
        { startDate: THROUGH, endDate: THROUGH, startRow: 0, rowLimit: 100, dimensions: ['page', 'query', 'date'], searchType: 'web' },
        {
          startDate: THROUGH, endDate: THROUGH, startRow: 0, rowLimit: 100, dimensions: ['page'], searchType: 'image',
          dimensionFilterGroups: [{ filters: [{ dimension: 'searchAppearance', operator: 'equals', expression: 'FAQ' }] }],
        },
      ]);
    });
  });
});
