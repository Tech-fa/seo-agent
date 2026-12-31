import type { PackJobContext } from '../../../core/sdk';
import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import * as pullModule from '../search-console/pull';
import { SEO_INDEX_STATE_COLLECTION, type SearchConsoleClient } from '../search-console/types';
import { runIndexFollowupsJob } from './jobs';
import { SEO_INDEX_FOLLOWUPS_COLLECTION } from './types';

describe('daily follow-up of indexing requests', () => {
  it('stores one inspection of the page for each agent', async () => {
    const store = new StoreService();
    store.attachForTests(new SqliteStore(':memory:'));
    const url = 'https://www.example.com/new';
    const property = 'sc-domain:example.com';
    for (const instanceId of ['a', 'b']) {
      store.put('instances', {
        id: instanceId,
        workspaceId: 'ws',
        kindId: 'seo',
        settings: { searchConsoleProperty: property },
        state: { status: 'idle' },
      });
      store.put(SEO_INDEX_FOLLOWUPS_COLLECTION, {
        instanceId,
        url,
        requestedAt: '2026-12-01T00:00:00.000Z',
        inspectDays: 0,
      });
    }
    jest.spyOn(pullModule, 'createGoogleSearchConsoleClient').mockResolvedValue({
      inspectUrl: async () => ({ checked: true }),
    } as Partial<SearchConsoleClient> as SearchConsoleClient);

    await runIndexFollowupsJob({ store, connections: {} } as unknown as PackJobContext);

    const stored = store.find(SEO_INDEX_STATE_COLLECTION, {});
    const expected = {
      workspaceId: 'ws',
      url,
      siteUrl: property,
      inspection: { checked: true },
      inspectedAt: expect.any(String),
    };
    expect(stored).toHaveLength(2);
    expect(stored).toContainEqual(expect.objectContaining({ ...expected, instanceId: 'a' }));
    expect(stored).toContainEqual(expect.objectContaining({ ...expected, instanceId: 'b' }));
  });
});
