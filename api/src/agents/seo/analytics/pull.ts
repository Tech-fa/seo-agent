import type { IStoreService } from '../../../core/sdk';
import { computeDataThrough } from '../search-console/dates';
import { hostFromDomainValue } from '../search-console/property-match';
import { normalizeLandingPath } from '../experience/path-normalize';
import {
  analyticsPullWindow,
  storeAnalyticsRows,
} from './analytics-store';
import type { Ga4Client, Ga4ReportRow } from './types';

function mergeReportRows(
  organic: Awaited<ReturnType<Ga4Client['runLandingPageReport']>>,
  total: Awaited<ReturnType<Ga4Client['runLandingPageReport']>>,
  siteHost: string,
): Ga4ReportRow[] {
  const byKey = new Map<string, Ga4ReportRow>();

  for (const row of total) {
    const path = normalizeLandingPath(row.landingPagePlusQueryString, siteHost);
    const key = `${path}\n${row.date}`;
    byKey.set(key, {
      path,
      date: row.date,
      sessionsTotal: row.sessions,
      engagedSessionsTotal: row.engagedSessions,
      keyEventsTotal: row.keyEvents,
      sessionsOrganic: 0,
      engagedSessionsOrganic: 0,
      keyEventsOrganic: 0,
    });
  }

  for (const row of organic) {
    const path = normalizeLandingPath(row.landingPagePlusQueryString, siteHost);
    const key = `${path}\n${row.date}`;
    const existing = byKey.get(key) ?? {
      path,
      date: row.date,
      sessionsTotal: 0,
      engagedSessionsTotal: 0,
      keyEventsTotal: 0,
      sessionsOrganic: 0,
      engagedSessionsOrganic: 0,
      keyEventsOrganic: 0,
    };
    existing.sessionsOrganic = row.sessions;
    existing.engagedSessionsOrganic = row.engagedSessions;
    existing.keyEventsOrganic = row.keyEvents;
    byKey.set(key, existing);
  }

  return [...byKey.values()];
}

export async function pullGa4Analytics(
  client: Ga4Client,
  store: IStoreService,
  input: {
    instanceId: string;
    workspaceId: string;
    property: string;
    domainValue: string;
    now?: Date;
  },
): Promise<{ rowCount: number; dataThrough: string }> {
  const now = input.now ?? new Date();
  const dataThrough = computeDataThrough(now);
  const { startDate } = analyticsPullWindow(store, input.instanceId, now);
  const siteHost = hostFromDomainValue(input.domainValue);

  const [organic, total] = await Promise.all([
    client.runLandingPageReport({
      property: input.property,
      startDate,
      endDate: dataThrough,
      organicOnly: true,
    }),
    client.runLandingPageReport({
      property: input.property,
      startDate,
      endDate: dataThrough,
      organicOnly: false,
    }),
  ]);

  const merged = mergeReportRows(organic, total, siteHost);
  storeAnalyticsRows(
    store,
    input.instanceId,
    input.workspaceId,
    merged,
    dataThrough,
  );
  return { rowCount: merged.length, dataThrough };
}