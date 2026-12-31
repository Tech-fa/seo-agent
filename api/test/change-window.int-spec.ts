import seoPack from '../src/agents/seo';
import { SEO_INDEX_STATE_COLLECTION, SEO_RANKINGS_COLLECTION } from '../src/agents/seo/search-console/types';
import { AgentsService } from '../src/core/agents/agents.service';
import { CHANGES_COLLECTION } from '../src/core/changes/change.types';
import { ChangesService } from '../src/core/changes/changes.service';
import { EventsService } from '../src/core/store/events.service';
import { SqliteStore } from '../src/core/store/sqlite-store';
import { StoreService } from '../src/core/store/store.service';

const PAGE = 'https://www.example.com/page';
const DAY = 86_400_000;
const LIVE = Date.parse('2026-01-01T10:00:00.000Z');

describe('when a change of the SEO agent is judged', () => {
  let store: StoreService;
  let changes: ChangesService;
  let nowMs: number;

  /** An inspection as the job stores it: one row per page, the whole answer of Google. */
  const inspected = (lastCrawlTime: string, other: Record<string, unknown> = {}) => {
    const { row, ...result } = other;
    store.put(SEO_INDEX_STATE_COLLECTION, {
      id: 'page',
      instanceId: 'ins-1',
      url: PAGE,
      inspectedAt: '2026-06-01T00:00:00.000Z',
      inspection: {
        status: 200,
        data: { inspectionResult: { indexStatusResult: { lastCrawlTime, ...result } } },
      },
      ...(row as Record<string, unknown>),
    });
  };
  /** `day` counts from the day the change went live. */
  const checkOnDay = async (day: number) => {
    nowMs = LIVE + day * DAY;
    await changes.runLifecyclePass();
    return store.get(CHANGES_COLLECTION, 'c1')!;
  };

  beforeEach(async () => {
    nowMs = LIVE;
    const sqlite = new SqliteStore(':memory:');
    store = new StoreService();
    store.attachForTests(sqlite);
    const events = new EventsService();
    events.attachForTests(sqlite);
    const agents = new AgentsService(store);
    agents.registerPackForTests({
      ...seoPack,
      evaluators: seoPack.evaluators!.map((evaluator) => ({ ...evaluator, isLive: async () => true })),
    });
    changes = new ChangesService();
    changes.attachForTests({ store, agents, events, nowMs: () => nowMs });
    inspected('2025-12-28T08:00:00Z');
    await changes.onCommittedChange({
      changeId: 'c1',
      instanceId: 'ins-1',
      workspaceId: 'ws-1',
      kindId: 'seo',
      changeKind: 'page',
      files: ['page.html'],
      targets: [PAGE],
      commitSha: 'sha',
      message: 'm',
      pushed: true,
    });
  });

  it('is 21 days after the first crawl, however often Google comes back', async () => {
    inspected('2026-01-04T08:00:00Z');
    await checkOnDay(4);
    inspected('2026-01-14T08:00:00Z');
    await checkOnDay(14);
    inspected('2026-01-24T08:00:00Z');

    expect(await checkOnDay(23)).toMatchObject({
      state: 'observing',
      window: {
        startAt: '2026-01-04T00:00:00.000Z',
        endAt: '2026-01-25T23:59:59.999Z',
        firstCrawlAt: '2026-01-04T08:00:00.000Z',
      },
    });
    expect(await checkOnDay(25)).toMatchObject({ state: 'complete', verdict: 'inconclusive' });
  });

  it('is 28 days after going live when Google did not come', async () => {
    expect(await checkOnDay(27)).toMatchObject({
      state: 'observing',
      window: { startAt: '2026-01-08T00:00:00.000Z', endAt: '2026-01-29T23:59:59.999Z' },
    });
    expect(await checkOnDay(29)).toMatchObject({ state: 'complete' });
  });

  it('does not move when the first crawl was on the seventh day', async () => {
    inspected('2026-01-08T08:00:00Z');
    await checkOnDay(8);
    inspected('2026-01-18T08:00:00Z');

    expect(await checkOnDay(18)).toMatchObject({
      window: { startAt: '2026-01-08T00:00:00.000Z' },
    });
  });

  it('starts again once when the first crawl comes later than that', async () => {
    await checkOnDay(10);
    inspected('2026-01-16T08:00:00Z');
    await checkOnDay(16);
    inspected('2026-01-26T08:00:00Z');

    expect(await checkOnDay(35)).toMatchObject({
      state: 'observing',
      window: { startAt: '2026-01-16T00:00:00.000Z', endAt: '2026-02-06T23:59:59.999Z' },
    });
    expect(await checkOnDay(37)).toMatchObject({ state: 'complete' });
  });

  it('comes for a change that was already observed before crawls were remembered', async () => {
    store.patch(CHANGES_COLLECTION, 'c1', {
      window: { startAt: '2026-01-08T00:00:00.000Z', endAt: '2026-01-29T23:59:59.999Z' },
    });
    inspected('2026-01-20T08:00:00Z');
    await checkOnDay(20);
    inspected('2026-01-30T08:00:00Z');
    await checkOnDay(30);
    inspected('2026-02-09T08:00:00Z');

    expect(await checkOnDay(39)).toMatchObject({ state: 'observing' });
    expect(await checkOnDay(41)).toMatchObject({ state: 'complete' });
  });

  it('is not put off when a crawl becomes known after the window is over', async () => {
    await checkOnDay(20);
    inspected('2026-01-29T08:00:00Z');

    expect(await checkOnDay(29)).toMatchObject({
      state: 'complete',
      window: { startAt: '2026-01-08T00:00:00.000Z', endAt: '2026-01-29T23:59:59.999Z' },
    });
  });

  it.each([
    ['another page', '2026-01-04T08:00:00Z', { row: { url: `${PAGE}/other` } }],
    ['another agent', '2026-01-04T08:00:00Z', { row: { instanceId: 'ins-2' } }],
    ['a failed visit', '2026-01-04T08:00:00Z', { pageFetchState: 'SERVER_ERROR' }],
    ['a time after the inspection', '2036-01-04T08:00:00Z', {}],
    ['no time at all', 'soon', {}],
  ])('does not use the crawl of %s', async (_what, time, other) => {
    inspected(time, other);

    const change = await checkOnDay(5);

    expect(change.window).toEqual({
      startAt: '2026-01-08T00:00:00.000Z',
      endAt: '2026-01-29T23:59:59.999Z',
    });
  });

  it('uses a time that Google writes in another form', async () => {
    inspected('Jan 4, 2026 08:00:00 GMT', { pageFetchState: 'SUCCESSFUL' });

    expect(await checkOnDay(5)).toMatchObject({
      window: { startAt: '2026-01-04T00:00:00.000Z', firstCrawlAt: '2026-01-04T08:00:00.000Z' },
    });
  });

  it('measures the days from the first crawl on', async () => {
    const ranking = (date: string, clicks: number) =>
      store.put(SEO_RANKINGS_COLLECTION, {
        instanceId: 'ins-1',
        page: PAGE,
        query: 'q',
        date,
        clicks,
        impressions: 100,
        position: 5,
      });
    ranking('2026-01-03', 1);
    ranking('2026-01-04', 2);
    ranking('2026-01-25', 4);
    ranking('2026-01-26', 8);
    inspected('2026-01-04T08:00:00Z');
    await checkOnDay(4);

    const change = await checkOnDay(26);

    expect(change.evidence).toMatchObject({ after: { total: { clicks: 6 } } });
  });
});
