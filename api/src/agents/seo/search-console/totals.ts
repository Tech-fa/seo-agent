import { createHash } from 'node:crypto';
import type { IStoreService, JsonPathFilter, StoreDocument } from '../../../core/sdk';
import { addDays, formatIsoDate, parseIsoDate, subtractMonths } from './dates';
import {
  FIRST_RUN_MONTHS,
  INCREMENTAL_OVERLAP_DAYS,
  SEO_PULL_STATE_COLLECTION,
  SEO_RANKINGS_COLLECTION,
  type SearchAnalyticsRow,
} from './types';

/**
 * Daily totals as Google counts them, hidden queries included. The two are
 * counted differently, so pages never add up to the site.
 */
export const SEO_PAGE_TOTALS_COLLECTION = 'seo_page_totals' as const;
export const SEO_SITE_TOTALS_COLLECTION = 'seo_site_totals' as const;

/** Where the numbers of a period come from. One comparison uses one source. */
export type TotalsSource = 'totals' | 'queries';

export type StoredRow = StoreDocument & {
  [key in 'page' | 'query' | 'date' | 'clicks' | 'impressions' | 'position' | 'dataThrough']?: unknown;
};

export interface DateRange {
  start: string;
  end: string;
}

export function lastDays(days: number, now = new Date()): DateRange {
  return { start: formatIsoDate(addDays(now, -days)), end: formatIsoDate(now) };
}

interface TotalsState {
  property: string;
  /** The first day that was asked for. */
  from: string;
  /** The last day Google had figures for, or null as long as it had none at all. */
  through: string | null;
}

function stateId(instanceId: string): string {
  return `${instanceId}:totals`;
}

export function getTotalsState(store: IStoreService, instanceId: string): TotalsState | null {
  return store.get(SEO_PULL_STATE_COLLECTION, stateId(instanceId)) as unknown as TotalsState | null;
}

/** The first day to ask for: 16 months back, or three days before the last one with figures. */
export function totalsStartDate(
  store: IStoreService,
  instanceId: string,
  property: string,
  now: Date,
): string {
  const state = getTotalsState(store, instanceId);
  return formatIsoDate(
    state?.property === property && state.through
      ? addDays(parseIsoDate(state.through), -INCREMENTAL_OVERLAP_DAYS)
      : subtractMonths(now, FIRST_RUN_MONTHS),
  );
}

export function storeTotals(
  store: IStoreService,
  input: {
    instanceId: string;
    workspaceId: string;
    property: string;
    startDate: string;
    /** Keys: page, date. */
    pageRows: SearchAnalyticsRow[];
    /** Keys: date. */
    siteRows: SearchAnalyticsRow[];
  },
): void {
  const { instanceId, workspaceId, property } = input;
  const state = getTotalsState(store, instanceId);
  const known = state?.property === property && state.through ? state : null;
  store.ensureIndex(SEO_PAGE_TOTALS_COLLECTION, 'page');
  store.ensureIndex(SEO_PAGE_TOTALS_COLLECTION, 'date');
  if (state && state.property !== property) {
    for (const collection of [SEO_PAGE_TOTALS_COLLECTION, SEO_SITE_TOTALS_COLLECTION]) {
      store.find(collection, { instanceId }).forEach((doc) => store.delete(collection, doc.id));
    }
  }
  const put = (collection: string, row: SearchAnalyticsRow, date: string, page?: string): void => {
    store.put(collection, {
      id: createHash('sha256').update([instanceId, date, page ?? ''].join('\n')).digest('hex'),
      workspaceId,
      instanceId,
      ...(page === undefined ? {} : { page }),
      date,
      clicks: row.clicks,
      impressions: row.impressions,
      ctr: row.ctr,
      position: row.position,
    });
  };
  for (const row of input.pageRows) {
    put(SEO_PAGE_TOTALS_COLLECTION, row, row.keys[1]!, row.keys[0]);
  }
  for (const row of input.siteRows) {
    put(SEO_SITE_TOTALS_COLLECTION, row, row.keys[0]!);
  }
  store.put(SEO_PULL_STATE_COLLECTION, {
    id: stateId(instanceId),
    workspaceId,
    instanceId,
    property,
    from: known?.from ?? input.startDate,
    // Google can be late. The next pull starts from what it did send, so no day is skipped.
    through: input.siteRows.map(({ keys }) => keys[0]!).sort().at(-1) ?? known?.through ?? null,
  });
}

/**
 * The totals, unless the period reaches back to days for which only query rows
 * are stored: before the first pull of totals, or more than 16 months before it.
 */
export function totalsSource(store: IStoreService, instanceId: string, start: string): TotalsSource {
  const state = getTotalsState(store, instanceId);
  if (!state?.through) {
    return 'queries';
  }
  const older = store.find(SEO_RANKINGS_COLLECTION, {
    instanceId,
    filters: [
      { path: 'date', op: 'gte', value: start },
      { path: 'date', op: 'lt', value: state.from },
    ],
    limit: 1,
  });
  return older.length === 0 ? 'totals' : 'queries';
}

function findInRange(
  store: IStoreService,
  collection: string,
  instanceId: string,
  { start, end }: DateRange,
  filters: JsonPathFilter[] = [],
): StoredRow[] {
  return store.find(collection, {
    instanceId,
    filters: [
      ...filters,
      { path: 'date', op: 'gte', value: start },
      { path: 'date', op: 'lte', value: end },
    ],
  });
}

/** Every query row of a period. Google leaves rare queries out of these. */
export function findQueryRows(
  store: IStoreService,
  instanceId: string,
  range: DateRange,
  { page, query }: { page?: string; query?: string } = {},
): StoredRow[] {
  return findInRange(store, SEO_RANKINGS_COLLECTION, instanceId, range, [
    ...(page ? [{ path: 'page', op: 'eq' as const, value: page }] : []),
    ...(query ? [{ path: 'query', op: 'eq' as const, value: query }] : []),
  ]);
}

/** Rows by page and date, for one page or for all. */
export function findPageRows(
  store: IStoreService,
  instanceId: string,
  range: DateRange,
  source: TotalsSource,
  page?: string,
): StoredRow[] {
  return source === 'queries'
    ? findQueryRows(store, instanceId, range, { page })
    : findInRange(
        store,
        SEO_PAGE_TOTALS_COLLECTION,
        instanceId,
        range,
        page ? [{ path: 'page', op: 'eq', value: page }] : [],
      );
}

/** Rows that add up to the whole property. */
export function findSiteRows(
  store: IStoreService,
  instanceId: string,
  range: DateRange,
  source: TotalsSource,
): StoredRow[] {
  return source === 'queries'
    ? findQueryRows(store, instanceId, range)
    : findInRange(store, SEO_SITE_TOTALS_COLLECTION, instanceId, range);
}

/** The share of clicks for which Google does not name the query, from 0 to 1. */
export function hiddenShare(allClicks: number, visibleClicks: number): number {
  return allClicks > 0 ? Math.max(0, Math.round((1 - visibleClicks / allClicks) * 1000) / 1000) : 0;
}
