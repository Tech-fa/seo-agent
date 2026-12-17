import { createHash } from 'node:crypto';
import type { IStoreService } from '../../../core/sdk';
import {
  INCREMENTAL_OVERLAP_DAYS,
  SEO_PULL_STATE_COLLECTION,
  SEO_RANKINGS_COLLECTION,
  type SeoPullState,
  type SeoRankingRow,
} from './types';
import { addDays, formatIsoDate, localDayKey, parseIsoDate } from './dates';

export function rankingDocumentId(
  page: string,
  query: string,
  date: string,
): string {
  const raw = `${page}\n${query}\n${date}`;
  return createHash('sha256').update(raw).digest('hex');
}

export function ensureRankingIndexes(store: IStoreService): void {
  store.ensureIndex(SEO_RANKINGS_COLLECTION, 'page');
  store.ensureIndex(SEO_RANKINGS_COLLECTION, 'query');
  store.ensureIndex(SEO_RANKINGS_COLLECTION, 'date');
}

export function getPullState(
  store: IStoreService,
  instanceId: string,
): SeoPullState {
  const doc = store.get(SEO_PULL_STATE_COLLECTION, instanceId);
  if (!doc) {
    return {};
  }
  return {
    property: typeof doc.property === 'string' ? doc.property : undefined,
    dataThrough:
      typeof doc.dataThrough === 'string' ? doc.dataThrough : undefined,
    lastPullAt:
      typeof doc.lastPullAt === 'string' ? doc.lastPullAt : undefined,
    lastPullLocalDay:
      typeof doc.lastPullLocalDay === 'string'
        ? doc.lastPullLocalDay
        : undefined,
  };
}

export function putPullState(
  store: IStoreService,
  instanceId: string,
  workspaceId: string,
  state: SeoPullState,
): void {
  store.put(SEO_PULL_STATE_COLLECTION, {
    id: instanceId,
    workspaceId,
    instanceId,
    ...state,
  });
}

export function maxStoredRankingDate(
  store: IStoreService,
  instanceId: string,
): string | null {
  const rows = store.find(SEO_RANKINGS_COLLECTION, {
    instanceId,
    sort: [{ path: 'date', direction: 'desc' }],
    limit: 1,
  });
  const date = rows[0]?.date;
  return typeof date === 'string' ? date : null;
}

export function storeRankingRows(
  store: IStoreService,
  instanceId: string,
  workspaceId: string,
  rows: SeoRankingRow[],
  dataThrough: string,
): void {
  ensureRankingIndexes(store);
  for (const row of rows) {
    store.put(SEO_RANKINGS_COLLECTION, {
      id: rankingDocumentId(row.page, row.query, row.date),
      workspaceId,
      instanceId,
      page: row.page,
      query: row.query,
      date: row.date,
      clicks: row.clicks,
      impressions: row.impressions,
      ctr: row.ctr,
      position: row.position,
      dataThrough,
    });
  }
}

export function pullWindow(
  store: IStoreService,
  instanceId: string,
  now: Date,
  firstRunMonths: number,
): { startDate: string; isFirstRun: boolean } {
  const maxDate = maxStoredRankingDate(store, instanceId);
  if (!maxDate) {
    const start = subtractMonthsSafe(now, firstRunMonths);
    return { startDate: formatIsoDate(start), isFirstRun: true };
  }
  const start = addDays(parseIsoDate(maxDate), -INCREMENTAL_OVERLAP_DAYS);
  return {
    startDate: formatIsoDate(start),
    isFirstRun: false,
  };
}

function subtractMonthsSafe(date: Date, months: number): Date {
  const copy = new Date(date.getTime());
  copy.setMonth(copy.getMonth() - months);
  return copy;
}

export function shouldPullToday(
  state: SeoPullState,
  now: Date,
  forceRefresh: boolean,
): boolean {
  if (forceRefresh) {
    return true;
  }
  const today = localDayKey(now);
  return state.lastPullLocalDay !== today;
}