import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import {
  checkChangeLive,
  resetLiveCheckDepsForTests,
  setLiveCheckDepsForTests,
} from '../evaluator/live-check';

describe('newpage live check (AC-4)', () => {
  const store = new StoreService();
  beforeAll(() => {
    store.attachForTests(new SqliteStore(':memory:'));
  });

  afterEach(() => {
    resetLiveCheckDepsForTests();
  });

  it('is not live without sitemap listing, then live when listed', async () => {
    const url = 'https://www.example.com/new/live-page';
    const instanceId = 'inst-live';

    setLiveCheckDepsForTests({
      fetchPage: async () => ({
        url,
        finalUrl: url,
        status: 200,
        headers: {},
        html: '<html><head><title>Live page</title></head><body><h1>Live</h1></body></html>',
        renderedInChrome: false,
      }),
    });

    const notLive = await checkChangeLive({
      store,
      instanceId,
      changeId: 'chg-1',
      kind: 'newPage',
      url,
    });
    expect(notLive).toBe(false);

    store.put('seo_sitemap_urls', {
      id: 'u1',
      instanceId,
      url,
    });

    const live = await checkChangeLive({
      store,
      instanceId,
      changeId: 'chg-1',
      kind: 'newPage',
      url,
    });
    expect(live).toBe(true);
  });
});