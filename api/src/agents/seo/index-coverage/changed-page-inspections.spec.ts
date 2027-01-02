import type { PackJobContext } from '../../../core/sdk';
import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import { getJobError } from '../search-console/agent-jobs';
import { getInspectCountToday, inspectQuotaDocId, SEO_INSPECT_QUOTA_COLLECTION } from '../search-console/inspect-quota';
import * as pullModule from '../search-console/pull';
import { MAX_URL_INSPECTIONS_PER_DAY, type SearchConsoleClient } from '../search-console/types';
import { runChangedPageInspectionsJob } from './jobs';
import { summarizeIndexCoverage } from './summarize-index';

const AGENT = 'agent';
const PROPERTY = 'sc-domain:example.com';
const PAGE = 'https://www.example.com/page';
const OTHER_PAGE = 'https://www.example.com/other';
const LIVE_AT = '2026-01-01T10:00:00';
const BEFORE_LIVE = '2025-12-28T08:00:00Z';
const AFTER_LIVE = '2026-01-03T08:00:00Z';

describe('daily inspection of changed pages', () => {
  let store: StoreService;
  let missingConnections: jest.Mock;
  let inspectUrl: jest.Mock;
  let openClient: jest.SpyInstance;
  let lastCrawlTime: string;

  const addChange = (id: string, page: string, fields: Record<string, unknown> = {}) =>
    store.put('changes', {
      id,
      workspaceId: 'ws',
      instanceId: AGENT,
      changeKind: 'page',
      state: 'observing',
      targets: [page],
      liveAt: new Date(LIVE_AT).toISOString(),
      ...fields,
    });
  const setQuotaUsed = (count: number) =>
    store.put(SEO_INSPECT_QUOTA_COLLECTION, {
      id: inspectQuotaDocId(AGENT, '2026-01-04'),
      workspaceId: 'ws',
      instanceId: AGENT,
      count,
    });
  const runJobAt = (localTime: string, connections: unknown = { missingConnections }) => {
    jest.setSystemTime(new Date(localTime));
    return runChangedPageInspectionsJob({ store, connections } as unknown as PackJobContext);
  };
  const inspectedPages = () => inspectUrl.mock.calls.map(([, url]) => url);

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    store = new StoreService();
    store.attachForTests(new SqliteStore(':memory:'));
    store.put('instances', {
      id: AGENT,
      workspaceId: 'ws',
      kindId: 'seo',
      settings: { searchConsoleProperty: PROPERTY },
      state: { status: 'idle' },
    });
    lastCrawlTime = BEFORE_LIVE;
    missingConnections = jest.fn().mockReturnValue([]);
    inspectUrl = jest.fn(async () => ({
      data: { inspectionResult: { indexStatusResult: { lastCrawlTime } } },
    }));
    openClient = jest
      .spyOn(pullModule, 'createGoogleSearchConsoleClient')
      .mockResolvedValue({ inspectUrl } as Partial<SearchConsoleClient> as SearchConsoleClient);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('inspects the page every day until its first crawl is known', async () => {
    addChange('c1', PAGE);

    await runJobAt('2026-01-02T07:45:00');
    await runJobAt('2026-01-03T07:45:00');
    lastCrawlTime = AFTER_LIVE;
    await runJobAt('2026-01-04T07:45:00');
    await runJobAt('2026-01-05T07:45:00');

    expect(inspectUrl.mock.calls).toEqual([
      [PROPERTY, PAGE],
      [PROPERTY, PAGE],
      [PROPERTY, PAGE],
    ]);
  });

  it('does not inspect a page again on the same day', async () => {
    addChange('c1', PAGE);

    await runJobAt('2026-01-02T07:45:00');
    await runJobAt('2026-01-02T18:00:00');

    expect(inspectedPages()).toEqual([PAGE]);
  });

  it('inspects a page with two changes once', async () => {
    addChange('c1', PAGE);
    addChange('c2', `${PAGE}#part`);

    await runJobAt('2026-01-02T07:45:00');

    expect(inspectedPages()).toEqual([PAGE]);
  });

  it('does not inspect a page whose first crawl is remembered on the change', async () => {
    addChange('c1', PAGE, { window: { startAt: '', endAt: '', firstCrawlAt: AFTER_LIVE } });
    addChange('c2', OTHER_PAGE);

    await runJobAt('2026-01-04T07:45:00');

    expect(inspectedPages()).toEqual([OTHER_PAGE]);
  });

  it.each(['pending_live', 'complete', 'stuck'])('does not inspect the page of a %s change', async (state) => {
    addChange('c1', PAGE, { state });

    await runJobAt('2026-01-04T07:45:00');

    expect(inspectUrl).not.toHaveBeenCalled();
  });

  it('stops when the daily quota is used up', async () => {
    setQuotaUsed(MAX_URL_INSPECTIONS_PER_DAY - 1);
    addChange('c1', PAGE);
    addChange('c2', OTHER_PAGE);

    await runJobAt('2026-01-04T07:45:00');

    expect(inspectUrl).toHaveBeenCalledTimes(1);
    expect(getInspectCountToday(store, AGENT)).toBe(MAX_URL_INSPECTIONS_PER_DAY);
  });

  it('does nothing when Search Console is not connected', async () => {
    missingConnections.mockImplementation((requirements) => requirements);
    addChange('c1', PAGE);

    await runJobAt('2026-01-04T07:45:00');

    expect(openClient).not.toHaveBeenCalled();
    expect(getJobError(store, AGENT, 'changed-page-inspections')).toBeNull();
  });

  it('does nothing when there are no connections at all', async () => {
    addChange('c1', PAGE);

    await runJobAt('2026-01-04T07:45:00', null);

    expect(openClient).not.toHaveBeenCalled();
  });

  it('inspects the other pages when Google refuses one, and tells the agent', async () => {
    addChange('c1', PAGE);
    addChange('c2', OTHER_PAGE);
    inspectUrl.mockRejectedValueOnce(Object.assign(new Error('Not in this property'), { status: 403 }));

    await expect(runJobAt('2026-01-04T07:45:00')).rejects.toThrow('Not in this property');

    expect(inspectedPages().sort()).toEqual([OTHER_PAGE, PAGE]);
    expect(await summarizeIndexCoverage({ store, workspaceId: 'ws', instanceId: AGENT })).toContain(
      'The last daily inspection of changed pages failed: Not in this property',
    );
  });

  it('stops when Google cannot be reached', async () => {
    addChange('c1', PAGE);
    addChange('c2', OTHER_PAGE);
    inspectUrl.mockRejectedValue(new Error('timeout'));

    await expect(runJobAt('2026-01-04T07:45:00')).rejects.toThrow('timeout');

    expect(inspectUrl).toHaveBeenCalledTimes(1);
  });
});
