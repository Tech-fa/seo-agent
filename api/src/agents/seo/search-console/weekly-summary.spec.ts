import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import seoPack from '..';
import { putPullState, storeRankingRows } from './rankings-store';
import { storeTotals } from './totals';
import type { SeoRankingRow } from './types';
import { seoWeeklySummaryProvider } from './weekly-summary';

describe('SEO part of the weekly summary', () => {
  let store: StoreService;

  function storeRow(instanceId: string, row: SeoRankingRow): void {
    storeRankingRows(store, {
      instanceId,
      workspaceId: 'w1',
      property: 'sc-domain:example.com',
      dataThrough: row.date,
      isFirstRun: false,
      rows: [row],
    });
  }

  function addDay(date: string, clicks: number, impressions: number, position: number, page = '/'): void {
    const row = { page, query: 'q', date, clicks, impressions, ctr: 0, position };
    storeRow('i1', row);
  }

  const lines = (instanceId = 'i1') =>
    seoWeeklySummaryProvider.lines({ store, workspaceId: 'w1', instanceId });

  beforeEach(() => {
    store = new StoreService();
    store.attachForTests(new SqliteStore(':memory:'));
  });

  it('compares the last seven days with figures with the seven days before', async () => {
    addDay('2026-06-14', 5, 100, 4);
    addDay('2026-06-08', 1, 300, 8);
    addDay('2026-06-07', 2, 50, 10);
    addDay('2026-06-01', 1, 50, 20);
    addDay('2026-05-31', 99, 999, 1);

    expect(await lines()).toEqual([
      'Seven days up to 2026-06-14',
      'Clicks: 6 (week before: 3)',
      'Impressions: 400 (week before: 100)',
      'Average position: 7.0 (week before: 15.0)',
      expect.stringContaining('rare searches'),
    ]);
  });

  it('uses the totals of the property for both weeks, hidden queries included', async () => {
    const siteDay = (date: string, clicks: number, impressions: number, position: number) =>
      ({ keys: [date], clicks, impressions, ctr: 0, position });
    addDay('2026-06-12', 1, 10, 2);
    addDay('2026-06-05', 1, 10, 2);
    storeTotals(store, {
      instanceId: 'i1', workspaceId: 'w1', property: 'sc-domain:a.example', startDate: '2026-02-14', pageRows: [],
      siteRows: [siteDay('2026-06-07', 20, 200, 6), siteDay('2026-06-08', 10, 100, 5), siteDay('2026-06-14', 30, 300, 5)],
    });

    expect(await lines()).toEqual([
      'Seven days up to 2026-06-14',
      'Clicks: 40 (week before: 20)',
      'Impressions: 400 (week before: 200)',
      'Average position: 5.0 (week before: 6.0)',
    ]);
  });

  it('says so when there is nothing to compare with', async () => {
    addDay('2026-06-14', 5, 100, 4);

    expect((await lines()).slice(0, 2)).toEqual([
      'Seven days up to 2026-06-14; there are no figures for the week before',
      'Clicks: 5',
    ]);
  });

  it('gives no position without impressions', async () => {
    addDay('2026-06-14', 0, 0, 0);

    expect(await lines()).toContain('Average position: none');
  });

  it('says so when Google has nothing for the latest days', async () => {
    addDay('2026-06-14', 5, 100, 4);
    putPullState(store, 'i1', 'w1', { dataThrough: '2026-06-28' });

    expect((await lines())[1]).toBe(
      'Google has no visits or impressions for the days after that, up to 2026-06-28',
    );
  });

  it('says nothing about later days when the figures are up to date', async () => {
    addDay('2026-06-14', 5, 100, 4);
    putPullState(store, 'i1', 'w1', { dataThrough: '2026-06-14' });

    expect((await lines())[1]).toBe('Clicks: 5');
  });

  it('counts the figures of its own site only', async () => {
    addDay('2026-06-14', 5, 100, 4);
    const other = { page: '/x', query: 'q', date: '2026-06-14', clicks: 9, impressions: 9, ctr: 0, position: 1 };
    storeRow('i2', other);

    expect(await lines()).toContain('Clicks: 5');
  });

  it('is part of the pack', () => {
    expect(seoPack.weeklySummaryProvider).toBe(seoWeeklySummaryProvider);
  });

  it('adds nothing for a site without figures of its own', async () => {
    addDay('2026-06-14', 5, 100, 4);

    expect(await lines('i2')).toEqual([]);
  });
});
