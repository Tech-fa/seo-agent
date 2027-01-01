import type { IStoreService } from '../../../core/sdk';
import { computeDataThrough } from '../search-console/dates';
import { hostFromDomainValue } from '../search-console/property-match';
import { normalizeLandingPath } from '../experience/path-normalize';
import {
  analyticsPullWindow,
  replaceAnalyticsRows,
} from './analytics-store';
import type { Ga4Client, Ga4ReportRow } from './types';

type LandingPageRows = Awaited<ReturnType<Ga4Client['runLandingPageReport']>>;

/** One row per page and day. Address variants of a page are added up. */
function mergeReportRows(
  organic: LandingPageRows,
  total: LandingPageRows,
  siteHost: string,
): Ga4ReportRow[] {
  const byKey = new Map<string, Ga4ReportRow>();
  const sumFor = (row: LandingPageRows[number]): Ga4ReportRow => {
    const path = normalizeLandingPath(row.landingPagePlusQueryString, siteHost);
    const key = `${path}\n${row.date}`;
    const sum = byKey.get(key) ?? {
      path,
      date: row.date,
      sessionsTotal: 0,
      engagedSessionsTotal: 0,
      keyEventsTotal: 0,
      sessionsOrganic: 0,
      engagedSessionsOrganic: 0,
      keyEventsOrganic: 0,
    };
    byKey.set(key, sum);
    return sum;
  };

  for (const row of total) {
    const sum = sumFor(row);
    sum.sessionsTotal += row.sessions;
    sum.engagedSessionsTotal += row.engagedSessions;
    sum.keyEventsTotal += row.keyEvents;
  }
  for (const row of organic) {
    const sum = sumFor(row);
    sum.sessionsOrganic += row.sessions;
    sum.engagedSessionsOrganic += row.engagedSessions;
    sum.keyEventsOrganic += row.keyEvents;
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
  // No rows at all points to a wrong property or lost access, so keep what is stored.
  if (merged.length > 0) {
    replaceAnalyticsRows(store, {
      instanceId: input.instanceId,
      workspaceId: input.workspaceId,
      startDate,
      dataThrough,
      rows: merged,
    });
  }
  return { rowCount: merged.length, dataThrough };
}