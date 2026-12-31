import { createHash } from 'node:crypto';
import type { IStoreService } from '../../../core/sdk';
import {
  formatIsoDate,
  parseIsoDate,
  addDays,
} from '../search-console/dates';
import { getPullState, pullWindow } from '../search-console/rankings-store';
import type { Ga4ReportRow } from './types';
import {
  ANALYTICS_FIRST_RUN_MONTHS,
  SEO_ANALYTICS_COLLECTION,
  SEO_ANALYTICS_PULL_STATE_COLLECTION,
  type SeoAnalyticsPullState,
} from './types';

export function analyticsRowId(path: string, date: string): string {
  const raw = `${path}\n${date}`;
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

export function maxStoredAnalyticsDate(
  store: IStoreService,
  instanceId: string,
): string | null {
  const rows = store.find(SEO_ANALYTICS_COLLECTION, {
    instanceId,
    sort: [{ path: 'date', direction: 'desc' }],
    limit: 1,
  });
  const date = rows[0]?.date;
  return typeof date === 'string' ? date : null;
}

export function analyticsPullWindow(
  store: IStoreService,
  instanceId: string,
  now: Date,
): { startDate: string } {
  const maxDate = maxStoredAnalyticsDate(store, instanceId);
  if (!maxDate) {
    const { startDate } = pullWindow(
      store,
      instanceId,
      getPullState(store, instanceId).property ?? '',
      now,
      ANALYTICS_FIRST_RUN_MONTHS,
    );
    return { startDate };
  }
  const start = addDays(parseIsoDate(maxDate), -3);
  return { startDate: formatIsoDate(start) };
}

export function storeAnalyticsRows(
  store: IStoreService,
  instanceId: string,
  workspaceId: string,
  rows: Ga4ReportRow[],
  dataThrough: string,
): void {
  store.ensureIndex(SEO_ANALYTICS_COLLECTION, 'path');
  store.ensureIndex(SEO_ANALYTICS_COLLECTION, 'date');
  for (const row of rows) {
    store.put(SEO_ANALYTICS_COLLECTION, {
      id: analyticsRowId(row.path, row.date),
      workspaceId,
      instanceId,
      path: row.path,
      date: row.date,
      sessionsOrganic: row.sessionsOrganic,
      engagedSessionsOrganic: row.engagedSessionsOrganic,
      keyEventsOrganic: row.keyEventsOrganic,
      sessionsTotal: row.sessionsTotal,
      engagedSessionsTotal: row.engagedSessionsTotal,
      keyEventsTotal: row.keyEventsTotal,
      dataThrough,
    });
  }
}