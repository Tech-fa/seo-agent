import type { IStoreService } from '../../../core/sdk';
import { addDays, formatIsoDate, parseIsoDate } from '../search-console/dates';
import { SEO_INDEX_STATE_COLLECTION } from '../search-console/types';
import {
  WINDOW_FALLBACK_DAYS,
  WINDOW_LENGTH_DAYS,
} from './types';

export function parseLastCrawlTime(inspection: unknown): string | null {
  if (!inspection || typeof inspection !== 'object') {
    return null;
  }
  const root = inspection as Record<string, unknown>;
  const inspectionResult = root.inspectionResult;
  const nested =
    inspectionResult && typeof inspectionResult === 'object'
      ? (inspectionResult as Record<string, unknown>).indexStatusResult
      : undefined;
  const indexStatus =
    root.indexStatusResult ?? root.indexStatus ?? nested;
  if (!indexStatus || typeof indexStatus !== 'object') {
    return null;
  }
  const last = (indexStatus as Record<string, unknown>).lastCrawlTime;
  return typeof last === 'string' ? last : null;
}

export function firstCrawlAfterLive(params: {
  store: IStoreService;
  instanceId: string;
  pageUrl: string;
  liveAtIso: string;
}): string | null {
  const liveMs = Date.parse(params.liveAtIso);
  const rows = params.store.find(SEO_INDEX_STATE_COLLECTION, {
    instanceId: params.instanceId,
    filters: [{ path: 'url', op: 'eq', value: params.pageUrl }],
    limit: 5000,
  });
  let earliest: string | null = null;
  for (const row of rows) {
    const crawl = parseLastCrawlTime(row.inspection);
    if (!crawl) {
      continue;
    }
    const crawlMs = Date.parse(crawl);
    if (!Number.isFinite(crawlMs) || crawlMs < liveMs) {
      continue;
    }
    if (!earliest || crawlMs < Date.parse(earliest)) {
      earliest = crawl;
    }
  }
  return earliest;
}

export function computeObservationWindow(params: {
  liveAtIso: string;
  firstCrawlAtIso: string | null;
}): { startAt: string; endAt: string } {
  const liveDay = parseIsoDate(params.liveAtIso.slice(0, 10));
  const startDay = params.firstCrawlAtIso
    ? parseIsoDate(params.firstCrawlAtIso.slice(0, 10))
    : addDays(liveDay, WINDOW_FALLBACK_DAYS);
  const endDay = addDays(startDay, WINDOW_LENGTH_DAYS);
  return {
    startAt: `${formatIsoDate(startDay)}T00:00:00.000Z`,
    endAt: `${formatIsoDate(endDay)}T23:59:59.999Z`,
  };
}

export function windowDateRange(window: {
  startAt: string;
  endAt: string;
}): { start: string; end: string } {
  return {
    start: window.startAt.slice(0, 10),
    end: window.endAt.slice(0, 10),
  };
}