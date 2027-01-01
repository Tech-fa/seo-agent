import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import {
  analyticsPageOne,
  analyticsPageTwo,
} from './fixtures/search-analytics';
import { computeDataThrough } from './dates';
import { pullSearchAnalytics } from './pull';
import { pullWindow, rankingDocumentId } from './rankings-store';
import type { SearchConsoleClient } from './types';
import { SEO_RANKINGS_COLLECTION } from './types';

function createMockClient(
  pages: Array<typeof analyticsPageOne>,
): SearchConsoleClient {
  let call = 0;
  return {
    listSites: async () => [],
    querySearchAnalytics: async (request) => {
      const page = pages[call] ?? [];
      call += 1;
      if (request.startRow >= page.length) {
        return [];
      }
      return page.slice(request.startRow);
    },
    listSitemaps: async () => ({}),
    submitSitemap: async () => ({}),
    inspectUrl: async () => ({}),
  };
}

describe('search analytics pull (AC-2)', () => {
  let store: StoreService;
  const instanceId = 'inst-1';
  const workspaceId = 'ws-1';
  const fixedNow = new Date('2026-12-16T12:00:00');

  beforeEach(() => {
    const backend = new SqliteStore(':memory:');
    store = new StoreService();
    store.attachForTests(backend);
  });

  it('stores paginated rows once on first run, overlaps 3 days on incremental, replaces revised rows, sets dataThrough', async () => {
    const client = createMockClient([analyticsPageOne]);
    const first = await pullSearchAnalytics(client, store, {
      instanceId,
      workspaceId,
      siteUrl: 'sc-domain:example.com',
      now: fixedNow,
    });
    expect(first.rowCount).toBe(2);
    expect(first.dataThrough).toBe(computeDataThrough(fixedNow));

    const ids = store.find(SEO_RANKINGS_COLLECTION, { instanceId });
    const uniqueIds = new Set(ids.map((d) => d.id));
    expect(uniqueIds.size).toBe(ids.length);

    const brandRow = store.get(
      SEO_RANKINGS_COLLECTION,
      rankingDocumentId(
        instanceId,
        'https://www.example.com/',
        'brand query',
        '2026-12-01',
      ),
    );
    expect(brandRow?.clicks).toBe(10);

    store.put(SEO_RANKINGS_COLLECTION, {
      id: rankingDocumentId(
        instanceId,
        'https://www.example.com/',
        'brand query',
        '2026-12-10',
      ),
      workspaceId,
      instanceId,
      property: 'sc-domain:example.com',
      page: 'https://www.example.com/',
      query: 'brand query',
      date: '2026-12-10',
      clicks: 1,
      impressions: 1,
      ctr: 1,
      position: 1,
      dataThrough: first.dataThrough,
    });

    const window = pullWindow(store, instanceId, 'sc-domain:example.com', fixedNow, 16);
    expect(window.isFirstRun).toBe(false);
    expect(window.startDate).toBe('2026-12-07');

    const client2 = createMockClient([analyticsPageTwo]);
    const second = await pullSearchAnalytics(client2, store, {
      instanceId,
      workspaceId,
      siteUrl: 'sc-domain:example.com',
      now: fixedNow,
    });
    expect(second.rowCount).toBe(2);

    const after = store.find(SEO_RANKINGS_COLLECTION, { instanceId });
    const afterIds = new Set(after.map((d) => d.id));
    expect(afterIds.size).toBe(after.length);

    const revised = store.get(
      SEO_RANKINGS_COLLECTION,
      rankingDocumentId(
        instanceId,
        'https://www.example.com/',
        'brand query',
        '2026-12-01',
      ),
    );
    expect(revised?.clicks).toBe(12);

    const dec2 = store.get(
      SEO_RANKINGS_COLLECTION,
      rankingDocumentId(
        instanceId,
        'https://www.example.com/',
        'brand query',
        '2026-12-02',
      ),
    );
    expect(dec2?.clicks).toBe(8);
  });
});