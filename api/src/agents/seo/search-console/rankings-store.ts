import { createHash } from 'node:crypto';
import type { IStoreService } from '../../../core/sdk';
import {
  INCREMENTAL_OVERLAP_DAYS,
  SEO_INDEX_STATE_COLLECTION,
  SEO_PULL_STATE_COLLECTION,
  SEO_RANKINGS_COLLECTION,
  type SeoPullState,
  type SeoRankingRow,
} from './types';
import { addDays, formatIsoDate, localDayKey, parseIsoDate } from './dates';

export function rankingDocumentId(
  instanceId: string,
  page: string,
  query: string,
  date: string,
): string {
  const raw = `${instanceId}\n${page}\n${query}\n${date}`;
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
    propertyChangedAt:
      typeof doc.propertyChangedAt === 'string' ? doc.propertyChangedAt : undefined,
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

/** The newest stored day of an agent, or only of its rows for `property`. */
export function maxStoredRankingDate(
  store: IStoreService,
  instanceId: string,
  property?: string,
): string | null {
  const rows = store.find(SEO_RANKINGS_COLLECTION, {
    instanceId,
    filters: property ? [{ path: 'property', op: 'eq', value: property }] : [],
    sort: [{ path: 'date', direction: 'desc' }],
    limit: 1,
  });
  const date = rows[0]?.date;
  return typeof date === 'string' ? date : null;
}

export function storeRankingRows(
  store: IStoreService,
  input: {
    instanceId: string;
    workspaceId: string;
    property: string;
    dataThrough: string;
    isFirstRun: boolean;
    rows: SeoRankingRow[];
  },
): void {
  const { instanceId, workspaceId, property, dataThrough, isFirstRun, rows } = input;
  ensureRankingIndexes(store);
  store.transaction((tx) => {
    if (isFirstRun) {
      // Rows of another property, or from before rows named one: those may also be incomplete.
      for (const row of tx.find(SEO_RANKINGS_COLLECTION, { instanceId })) {
        tx.delete(SEO_RANKINGS_COLLECTION, row.id);
      }
    }
    for (const row of tx.find(SEO_INDEX_STATE_COLLECTION, { instanceId })) {
      if (row.siteUrl !== property) {
        tx.delete(SEO_INDEX_STATE_COLLECTION, row.id);
      }
    }
    for (const row of rows) {
      tx.put(SEO_RANKINGS_COLLECTION, {
        id: rankingDocumentId(instanceId, row.page, row.query, row.date),
        workspaceId,
        instanceId,
        property,
        ...row,
        dataThrough,
      });
    }
  });
}

export function pullWindow(
  store: IStoreService,
  instanceId: string,
  property: string,
  now: Date,
  firstRunMonths: number,
): { startDate: string; isFirstRun: boolean } {
  const maxDate = maxStoredRankingDate(store, instanceId, property);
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