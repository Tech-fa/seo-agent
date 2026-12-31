import type { PackChangeContext } from '../../../core/sdk';
import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import { putPullState, storeRankingRows } from '../search-console/rankings-store';
import { seoPageRankEvaluator } from './rank-evaluator';

const PAGE = 'https://www.example.com/page';
const COMMIT_AT = '2026-10-29T10:00:00.000Z';

describe('verdict of a change when the Search Console property changed', () => {
  /** The page fell from place 5 to 20 while the other pages stayed at 8. */
  const verdictWith = async (propertyChangedAt?: string) => {
    const store = new StoreService();
    store.attachForTests(new SqliteStore(':memory:'));
    const row = (page: string, date: string, position: number) => ({
      page,
      query: 'q',
      date,
      clicks: 10,
      impressions: 1000,
      ctr: 0.01,
      position,
    });
    storeRankingRows(store, {
      instanceId: 'ins-1',
      workspaceId: 'ws-1',
      property: 'sc-domain:example.com',
      dataThrough: '2026-12-01',
      isFirstRun: true,
      rows: [
        row(PAGE, '2026-10-20', 5),
        row(PAGE, '2026-11-20', 20),
        row('https://www.example.com/', '2026-10-20', 8),
        row('https://www.example.com/', '2026-11-20', 8),
      ],
    });
    store.put('changes', { id: 'c1', recordedAt: COMMIT_AT });
    putPullState(store, 'ins-1', 'ws-1', { propertyChangedAt });
    const ctx = {
      store,
      instanceId: 'ins-1',
      workspaceId: 'ws-1',
      changeId: 'c1',
      change: { targets: [PAGE] },
    } as unknown as PackChangeContext;
    const baseline = await seoPageRankEvaluator.baseline(ctx);
    const window = { startAt: '2026-11-06T00:00:00.000Z', endAt: '2026-11-27T23:59:59.999Z' };
    const outcome = await seoPageRankEvaluator.verdict({
      ...ctx,
      change: { ...ctx.change, baseline, window },
    });
    return typeof outcome === 'string' ? outcome : outcome.verdict;
  };

  it.each([
    ['revert', 'never changed', undefined],
    ['revert', 'changed before it', '2026-10-01T00:00:00.000Z'],
    ['inconclusive', 'changed after it', '2026-11-10T00:00:00.000Z'],
  ])('is %s when the property %s', async (expected, _when, propertyChangedAt) => {
    await expect(verdictWith(propertyChangedAt)).resolves.toBe(expected);
  });
});
