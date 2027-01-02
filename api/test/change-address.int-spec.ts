import seoPack from '../src/agents/seo';
import { storeInspection } from '../src/agents/seo/search-console/index-state';
import { SEO_RANKINGS_COLLECTION } from '../src/agents/seo/search-console/types';
import { AgentsService } from '../src/core/agents/agents.service';
import { CHANGES_COLLECTION } from '../src/core/changes/change.types';
import { ChangesService } from '../src/core/changes/changes.service';
import { EventsService } from '../src/core/store/events.service';
import { SqliteStore } from '../src/core/store/sqlite-store';
import { StoreService } from '../src/core/store/store.service';

const OTHER_PAGE = 'https://www.example.com/other';
const DAY = 86_400_000;
const LIVE = Date.parse('2026-01-01T10:00:00.000Z');
const TYPED_AND_FULL = [
  ['https://www.example.com', 'https://www.example.com/'],
  ['https://WWW.example.com/a', 'https://www.example.com/a'],
  ['https://www.example.com/é', 'https://www.example.com/%C3%A9'],
  ['https://www.example.com/a#x', 'https://www.example.com/a'],
];

describe('a change whose page address is typed in another form than Google uses', () => {
  let store: StoreService;
  let changes: ChangesService;
  let nowMs: number;

  const ranking = (page: string, date: string, position: number) =>
    store.put(SEO_RANKINGS_COLLECTION, {
      instanceId: 'ins-1',
      page,
      query: 'q',
      date,
      clicks: 10,
      impressions: 1000,
      position,
    });
  /** The page falls from place 5 to 20, which is a reason to revert. */
  const pageFalls = (page: string) => {
    ranking(page, '2025-12-20', 5);
    ranking(page, '2026-01-10', 20);
  };
  const crawled = (url: string) =>
    storeInspection(store, {
      workspaceId: 'ws-1',
      instanceId: 'ins-1',
      siteUrl: 'sc-domain:example.com',
      url,
      inspection: { indexStatusResult: { lastCrawlTime: '2026-01-04T08:00:00Z' } },
    });
  const commit = (changeId: string, target: string) =>
    changes.onCommittedChange({
      changeId,
      instanceId: 'ins-1',
      workspaceId: 'ws-1',
      kindId: 'seo',
      changeKind: 'page',
      files: ['page.html'],
      targets: [target],
      commitSha: 'sha',
      message: 'm',
      pushed: true,
    });
  /** `day` counts from the day the change went live. */
  const checkOnDay = async (day: number) => {
    nowMs = LIVE + day * DAY;
    await changes.runLifecyclePass();
    return store.get(CHANGES_COLLECTION, 'c1')!;
  };

  beforeEach(() => {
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
    store.put(CHANGES_COLLECTION, { id: 'c1', recordedAt: '2026-01-01T10:00:00.000Z' });
    ranking(OTHER_PAGE, '2025-12-20', 8);
    ranking(OTHER_PAGE, '2026-01-10', 8);
  });

  it.each(TYPED_AND_FULL)('finds the rows and the crawl of %s', async (typed, full) => {
    pageFalls(full);
    crawled(full);
    await commit('c1', typed);

    expect(await checkOnDay(26)).toMatchObject({
      state: 'complete',
      verdict: 'revert',
      baseline: { page: full, trackedQueryStrings: ['q'] },
      window: { firstCrawlAt: '2026-01-04T08:00:00.000Z' },
      evidence: { before: { page: full, total: { position: 5 } }, after: { total: { position: 20 } } },
    });
  });

  it.each(TYPED_AND_FULL)('finds a crawl that was inspected as %s', async (typed, full) => {
    crawled(typed);
    await commit('c1', full);

    expect(await checkOnDay(5)).toMatchObject({
      window: { firstCrawlAt: '2026-01-04T08:00:00.000Z' },
    });
  });

  it.each(TYPED_AND_FULL)('finishes when it is already observed as %s', async (typed, full) => {
    await commit('c1', typed);
    pageFalls(full);
    const { baseline } = store.get(CHANGES_COLLECTION, 'c1')!;
    store.patch(CHANGES_COLLECTION, 'c1', {
      baseline: { ...(baseline as object), page: typed },
    });

    expect(await checkOnDay(30)).toMatchObject({
      state: 'complete',
      verdict: 'revert',
      evidence: { perQuery: [{ query: 'q', baseline: { position: 5 }, window: { position: 20 } }] },
    });
  });

  it('is not part of the control of another change', async () => {
    pageFalls('https://www.example.com/');
    await commit('c1', 'https://www.example.com/a');
    await commit('c2', 'https://www.example.com');

    expect(await checkOnDay(30)).toMatchObject({
      evidence: { after: { control: { impressions: 1000, position: 8 } } },
    });
  });

  it('is still recorded when the address cannot be read', async () => {
    await expect(commit('c1', 'https://')).resolves.toMatchObject({ targets: ['https://'] });
  });
});
