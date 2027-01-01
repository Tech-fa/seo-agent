import { createHash } from 'node:crypto';
import type { PackJobContext } from '../../../core/sdk';
import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import { storeInspection } from './index-state';
import * as pullModule from './pull';
import { getPullState } from './rankings-store';
import { runSearchConsoleJob } from './sync';
import {
  SEO_INDEX_STATE_COLLECTION,
  SEO_RANKINGS_COLLECTION,
  type SearchAnalyticsRow,
  type SearchConsoleClient,
} from './types';

const SITE = 'sc-domain:example.com';
const OTHER_SITE = 'sc-domain:other.example';
const PAGE = 'https://www.example.com/';
const OTHER_PAGE = 'https://www.other.example/';
/** Three days before "today", 16 December: the newest day Google has. */
const NEWEST = '2026-12-13';
const FIRST_RUN_START = '2025-08-16';

function row(page: string, date: string, clicks: number): SearchAnalyticsRow {
  return { keys: [page, 'q', date], clicks, impressions: 10, ctr: 0.1, position: 5 };
}

describe('daily Search Console pull for each agent and property', () => {
  let store: StoreService;
  let google: Record<string, SearchAnalyticsRow[] | Error>;
  let requests: Array<{ siteUrl: string; startDate: string }>;

  const client = {
    listSites: async () => Object.keys(google),
    querySearchAnalytics: async ({ siteUrl, startDate, dimensions }) => {
      if (dimensions) {
        // The totals and the breakdowns name their dimensions. These tests are about the query rows.
        return [];
      }
      requests.push({ siteUrl, startDate });
      const answer = google[siteUrl]!;
      if (answer instanceof Error) {
        throw answer;
      }
      return answer.filter(({ keys }) => keys[2]! >= startDate);
    },
  } as Partial<SearchConsoleClient> as SearchConsoleClient;

  const addAgent = (id: string, searchConsoleProperty = SITE) =>
    store.put('instances', {
      id,
      workspaceId: 'ws',
      kindId: 'seo',
      settings: { searchConsoleProperty },
      state: { status: 'idle' },
      profile: { domain: { value: 'example.com' } },
    });
  const runJob = () =>
    runSearchConsoleJob({
      store,
      connections: {},
      instances: { get: () => null },
    } as unknown as PackJobContext);
  const runNextDay = async () => {
    jest.setSystemTime(Date.now() + 86_400_000);
    await runJob();
  };
  const clicksByPage = (instanceId: string) =>
    store
      .find(SEO_RANKINGS_COLLECTION, { instanceId, sort: [{ path: 'date', direction: 'asc' }] })
      .map(({ page, date, clicks }) => [page, date, clicks]);
  /** A row as stored before the agent was part of the id. */
  const storeOldRanking = (instanceId: string, page: string, date: string, clicks: number) =>
    store.put(SEO_RANKINGS_COLLECTION, {
      id: createHash('sha256').update(`${page}\nq\n${date}`).digest('hex'),
      workspaceId: 'ws',
      instanceId,
      page,
      query: 'q',
      date,
      clicks,
    });
  const inspect = (instanceId: string, url: string, siteUrl: string) =>
    storeInspection(store, { workspaceId: 'ws', instanceId, url, siteUrl, inspection: {} });
  const inspectedUrls = (instanceId: string) =>
    store.find(SEO_INDEX_STATE_COLLECTION, { instanceId }).map(({ url }) => url);

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-12-16T12:00:00'), doNotFake: ['setImmediate', 'nextTick'] });
    store = new StoreService();
    store.attachForTests(new SqliteStore(':memory:'));
    requests = [];
    google = {
      [SITE]: [row(PAGE, '2026-06-01', 3), row(PAGE, NEWEST, 4)],
      [OTHER_SITE]: [row(OTHER_PAGE, '2026-06-01', 7)],
    };
    jest.spyOn(pullModule, 'createGoogleSearchConsoleClient').mockResolvedValue(client);
    addAgent('a');
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('gives two agents on one property all rows each', async () => {
    addAgent('b');

    await runJob();

    const all = [[PAGE, '2026-06-01', 3], [PAGE, NEWEST, 4]];
    expect(clicksByPage('a')).toEqual(all);
    expect(clicksByPage('b')).toEqual(all);
  });

  it('goes on from the newest day for two agents on one property', async () => {
    addAgent('b');
    await runJob();
    requests = [];

    await runNextDay();

    expect(requests).toEqual([
      { siteUrl: SITE, startDate: '2026-12-10' },
      { siteUrl: SITE, startDate: '2026-12-10' },
    ]);
    expect(clicksByPage('a')).toHaveLength(2);
    expect(clicksByPage('b')).toHaveLength(2);
  });

  it('starts again without the old rows when the property changes, also on the same day', async () => {
    await runJob();
    addAgent('a', OTHER_SITE);
    requests = [];

    await runJob();

    expect(requests).toEqual([{ siteUrl: OTHER_SITE, startDate: FIRST_RUN_START }]);
    expect(clicksByPage('a')).toEqual([[OTHER_PAGE, '2026-06-01', 7]]);
    expect(getPullState(store, 'a').property).toBe(OTHER_SITE);
  });

  it('removes the old rows when the new property has no data yet', async () => {
    await runJob();
    addAgent('a', OTHER_SITE);
    google[OTHER_SITE] = [];

    await runJob();

    expect(clicksByPage('a')).toEqual([]);
  });

  it('keeps the old rows until the pull of the new property succeeds', async () => {
    await runJob();
    addAgent('a', OTHER_SITE);
    google[OTHER_SITE] = new Error('No access');

    await expect(runJob()).rejects.toThrow('No access');

    expect(clicksByPage('a')).toHaveLength(2);
  });

  it('leaves the rows of another agent alone when the property changes', async () => {
    addAgent('b');
    await runJob();
    addAgent('a', OTHER_SITE);

    await runJob();

    expect(clicksByPage('b')).toHaveLength(2);
  });

  it('removes only the inspections made for the old property', async () => {
    await runJob();
    inspect('a', PAGE, SITE);
    inspect('b', PAGE, SITE);
    addAgent('a', OTHER_SITE);
    inspect('a', OTHER_PAGE, OTHER_SITE);

    await runJob();

    expect(inspectedUrls('a')).toEqual([OTHER_PAGE]);
    expect(inspectedUrls('b')).toEqual([PAGE]);
  });

  it('removes inspections for another property also when it was never pulled', async () => {
    await runJob();
    inspect('a', PAGE, SITE);
    inspect('a', OTHER_PAGE, OTHER_SITE);

    await runNextDay();

    expect(inspectedUrls('a')).toEqual([PAGE]);
  });

  it('stores nothing when the property changes during the pull', async () => {
    const answer = client.querySearchAnalytics;
    jest.spyOn(client, 'querySearchAnalytics').mockImplementationOnce((request) => {
      addAgent('a', OTHER_SITE);
      return answer(request);
    });

    await expect(runJob()).rejects.toThrow('changed during the pull');

    expect(clicksByPage('a')).toEqual([]);
    expect(getPullState(store, 'a')).toEqual({});
  });

  it('remembers when the property changed', async () => {
    await runJob();
    expect(getPullState(store, 'a').propertyChangedAt).toBeUndefined();
    addAgent('a', OTHER_SITE);
    const changedAt = new Date().toISOString();
    await runJob();

    await runNextDay();

    expect(getPullState(store, 'a').propertyChangedAt).toBe(changedAt);
  });

  it('counts nothing twice after an upgrade, and brings back rows another agent had taken', async () => {
    storeOldRanking('a', PAGE, NEWEST, 4);
    storeOldRanking('b', PAGE, '2026-06-01', 3);

    await runJob();

    expect(clicksByPage('a')).toEqual([[PAGE, '2026-06-01', 3], [PAGE, NEWEST, 4]]);
    expect(clicksByPage('b')).toEqual([[PAGE, '2026-06-01', 3]]);
  });

  it('pulls all months only once after an upgrade', async () => {
    storeOldRanking('a', PAGE, NEWEST, 4);

    await runJob();
    await runNextDay();

    expect(requests.map(({ startDate }) => startDate)).toEqual([FIRST_RUN_START, '2026-12-10']);
  });
});

describe('stored inspections', () => {
  let store: StoreService;
  const inspection = (instanceId: string) => ({
    workspaceId: 'ws',
    instanceId,
    url: PAGE,
    siteUrl: SITE,
    inspection: { by: instanceId },
  });
  const storedFor = (instanceId: string) =>
    store.find(SEO_INDEX_STATE_COLLECTION, { instanceId }).map((doc) => doc.inspection);
  /** The id was made of the URL alone. */
  const storeOldInspection = (instanceId: string) =>
    store.put(SEO_INDEX_STATE_COLLECTION, {
      ...inspection(instanceId),
      id: Buffer.from(PAGE).toString('base64url'),
      inspection: 'old',
    });

  beforeEach(() => {
    store = new StoreService();
    store.attachForTests(new SqliteStore(':memory:'));
  });

  it('are kept for each agent', () => {
    storeInspection(store, inspection('a'));
    storeInspection(store, inspection('b'));

    expect(storedFor('a')).toEqual([{ by: 'a' }]);
    expect(storedFor('b')).toEqual([{ by: 'b' }]);
  });

  it('keep only the latest of a URL', () => {
    storeInspection(store, inspection('a'));
    storeInspection(store, inspection('a'));

    expect(storedFor('a')).toHaveLength(1);
  });

  it('take the place of one stored before the upgrade', () => {
    storeOldInspection('a');

    storeInspection(store, inspection('a'));

    expect(storedFor('a')).toEqual([{ by: 'a' }]);
  });

  it('leave one of another agent from before the upgrade alone', () => {
    storeOldInspection('b');

    storeInspection(store, inspection('a'));

    expect(storedFor('b')).toEqual(['old']);
  });
});
