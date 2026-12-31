import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import { storeRankingRows } from '../search-console/rankings-store';
import { computeBaseline } from './baseline';

const PAGE = 'https://www.example.com/page';

describe('seo rank baseline (AC-1)', () => {
  let store: StoreService;

  beforeEach(() => {
    const sqlite = new SqliteStore(':memory:');
    store = new StoreService();
    store.attachForTests(sqlite);
  });

  it('tracks queries with >= 10 baseline impressions and correct totals', () => {
    const queries = ['q1', 'q2', 'q3', 'q4', 'q5'];
    const impressions = [12, 11, 10, 9, 0];
    const rows = queries.flatMap((query, index) => [
      {
        page: PAGE,
        query,
        date: '2026-01-05',
        clicks: index + 1,
        impressions: impressions[index],
        ctr: 0.1,
        position: 3 + index,
      },
    ]);
    storeRankingRows(store, {
      instanceId: 'ins-1',
      workspaceId: 'ws-1',
      property: 'sc-domain:example.com',
      dataThrough: '2026-01-08',
      isFirstRun: true,
      rows,
    });

    const baseline = computeBaseline({
      store,
      instanceId: 'ins-1',
      page: PAGE,
      kind: 'page',
      commitAt: '2026-02-01T12:00:00.000Z',
    });

    expect(baseline.queries).toHaveLength(3);
    expect(baseline.queries.map((q) => q.query).sort()).toEqual(['q1', 'q2', 'q3']);

    const q1 = baseline.queries.find((q) => q.query === 'q1');
    expect(q1).toEqual({
      query: 'q1',
      clicks: 1,
      impressions: 12,
      position: 3,
    });

    expect(baseline.total.clicks).toBe(1 + 2 + 3);
    expect(baseline.total.impressions).toBe(12 + 11 + 10);
    const weighted =
      (3 * 12 + 4 * 11 + 5 * 10) / (12 + 11 + 10);
    expect(baseline.total.position).toBeCloseTo(weighted, 5);
  });
});