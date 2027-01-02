import type { IStoreService, PackChangeWindow } from '../../../core/sdk';
import { lastCrawlTime, pageFetchState } from '../index-coverage/inspection';
import { addDays, formatIsoDate, parseIsoDate } from '../search-console/dates';
import { SEO_INDEX_STATE_COLLECTION } from '../search-console/types';
import {
  WINDOW_FALLBACK_DAYS,
  WINDOW_LENGTH_DAYS,
} from './types';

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
    const crawlMs = Date.parse(lastCrawlTime(row.inspection) ?? '');
    if (!Number.isFinite(crawlMs) || crawlMs < liveMs) {
      continue;
    }
    // The answer is kept for good, so a time that cannot be right must not get in.
    if (crawlMs > Date.parse(String(row.inspectedAt))) {
      continue;
    }
    const fetchState = pageFetchState(row.inspection);
    if (fetchState && fetchState !== 'SUCCESSFUL') {
      continue;
    }
    if (!earliest || crawlMs < Date.parse(earliest)) {
      earliest = new Date(crawlMs).toISOString();
    }
  }
  return earliest;
}

/** The store keeps the latest crawl only, so the first one is remembered on the change. */
export function knownFirstCrawl(
  params: Parameters<typeof firstCrawlAfterLive>[0] & { window?: PackChangeWindow },
): string | null {
  return params.window?.firstCrawlAt ?? firstCrawlAfterLive(params);
}

export function computeObservationWindow(params: {
  liveAtIso: string;
  firstCrawlAtIso: string | null;
}): PackChangeWindow {
  const liveDay = parseIsoDate(params.liveAtIso.slice(0, 10));
  const startDay = params.firstCrawlAtIso
    ? parseIsoDate(params.firstCrawlAtIso.slice(0, 10))
    : addDays(liveDay, WINDOW_FALLBACK_DAYS);
  const endDay = addDays(startDay, WINDOW_LENGTH_DAYS);
  return {
    startAt: `${formatIsoDate(startDay)}T00:00:00.000Z`,
    endAt: `${formatIsoDate(endDay)}T23:59:59.999Z`,
    ...(params.firstCrawlAtIso ? { firstCrawlAt: params.firstCrawlAtIso } : {}),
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