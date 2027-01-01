import { createHash } from 'node:crypto';
import type { IStoreService } from '../../../core/sdk';
import {
  formatIsoDate,
  parseIsoDate,
  addDays,
  subtractMonths,
} from '../search-console/dates';
import type { Ga4ReportRow } from './types';
import {
  ANALYTICS_FIRST_RUN_MONTHS,
  ANALYTICS_INCREMENTAL_OVERLAP_DAYS,
  SEO_ANALYTICS_COLLECTION,
  SEO_ANALYTICS_PULL_STATE_COLLECTION,
  type SeoAnalyticsPullState,
} from './types';

export function analyticsRowId(
  instanceId: string,
  path: string,
  date: string,
): string {
  const raw = `${instanceId}\n${path}\n${date}`;
  return createHash('sha256').update(raw).digest('hex');
}

export function getAnalyticsPullState(
  store: IStoreService,
  instanceId: string,
): SeoAnalyticsPullState {
  const doc = store.get(SEO_ANALYTICS_PULL_STATE_COLLECTION, instanceId);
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

export function putAnalyticsPullState(
  store: IStoreService,
  instanceId: string,
  workspaceId: string,
  state: SeoAnalyticsPullState,
): void {
  store.put(SEO_ANALYTICS_PULL_STATE_COLLECTION, {
    id: instanceId,
    workspaceId,
    instanceId,
    ...state,
  });
}

export function analyticsPullWindow(
  store: IStoreService,
  instanceId: string,
  now: Date,
): { startDate: string } {
  const [newest] = store.find(SEO_ANALYTICS_COLLECTION, {
    instanceId,
    sort: [{ path: 'date', direction: 'desc' }],
    limit: 1,
  });
  const path = String(newest?.path);
  const date = String(newest?.date);
  // Rows with the former ids miss visits, and other sites may have taken some: pull all again.
  const start =
    newest?.id === analyticsRowId(instanceId, path, date)
      ? addDays(parseIsoDate(date), -ANALYTICS_INCREMENTAL_OVERLAP_DAYS)
      : subtractMonths(now, ANALYTICS_FIRST_RUN_MONTHS);
  return { startDate: formatIsoDate(start) };
}

/** Puts `rows` in place of everything this instance has stored from `startDate` on. */
export function replaceAnalyticsRows(
  store: IStoreService,
  input: {
    instanceId: string;
    workspaceId: string;
    startDate: string;
    dataThrough: string;
    rows: Ga4ReportRow[];
  },
): void {
  const { instanceId, workspaceId, startDate, dataThrough, rows } = input;
  store.ensureIndex(SEO_ANALYTICS_COLLECTION, 'path');
  store.ensureIndex(SEO_ANALYTICS_COLLECTION, 'date');
  store.transaction((tx) => {
    const stored = tx.find(SEO_ANALYTICS_COLLECTION, {
      instanceId,
      filters: [{ path: 'date', op: 'gte', value: startDate }],
    });
    for (const { id } of stored) {
      tx.delete(SEO_ANALYTICS_COLLECTION, id);
    }
    for (const row of rows) {
      tx.put(SEO_ANALYTICS_COLLECTION, {
        id: analyticsRowId(instanceId, row.path, row.date),
        workspaceId,
        instanceId,
        ...row,
        dataThrough,
      });
    }
  });
}
