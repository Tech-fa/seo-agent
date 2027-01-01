import type { IStoreService } from '../../../core/sdk';
import { addDays, formatIsoDate, parseIsoDate } from './dates';
import {
  INCREMENTAL_OVERLAP_DAYS,
  SCROLL_ROW_LIMIT,
  SEO_PULL_STATE_COLLECTION,
  type SearchAnalyticsQueryRequest,
  type SearchAnalyticsRow,
  type SearchConsoleClient,
} from './types';

/** One document per day and breakdown, with the rows of that day. */
export const SEO_SEARCH_BREAKDOWNS_COLLECTION = 'seo_search_breakdowns' as const;

export const BREAKDOWN_KINDS = ['device', 'country', 'image', 'appearance'] as const;
export type BreakdownKind = (typeof BREAKDOWN_KINDS)[number];

/** Two windows of 28 days, so a first run can already compare. */
export const BREAKDOWN_FIRST_RUN_DAYS = 56;
const KEEP_DAYS = 90;
/** Google returns at most 50,000 rows for a day and search type. */
const MAX_REQUESTS_PER_DAY_AND_KIND = 2;
const APPEARANCE_WINDOW_DAYS = 28;
const MAX_APPEARANCE_TYPES = 20;
const MAX_APPEARANCE_PAGES = 100;
/** Google is sometimes later than usual. A longer gap is a site without traffic. */
const MAX_DAYS_LATE = 3;

const REQUESTS: Record<
  BreakdownKind,
  Required<Pick<SearchAnalyticsQueryRequest, 'dimensions' | 'searchType'>>
> = {
  device: { dimensions: ['page', 'device'], searchType: 'web' },
  country: { dimensions: ['country'], searchType: 'web' },
  image: { dimensions: ['page'], searchType: 'image' },
  appearance: { dimensions: ['searchAppearance'], searchType: 'web' },
};

export interface SearchMetrics {
  clicks: number;
  impressions: number;
  position: number;
}

export interface BreakdownRow extends SearchMetrics {
  page?: string;
  /** The device, country or search appearance. */
  group?: string;
}

export interface AppearancePages {
  type: string;
  pages: (SearchMetrics & { page: string })[];
}

export interface BreakdownState {
  dataThrough: string | null;
  /** What went wrong in the last pull. The days before it are kept. */
  error: string | null;
}

export interface BreakdownPullInput {
  client: SearchConsoleClient;
  store: IStoreService;
  instanceId: string;
  workspaceId: string;
  siteUrl: string;
  dataThrough: string;
}

function metrics({ clicks, impressions, position }: SearchAnalyticsRow): SearchMetrics {
  return { clicks, impressions, position };
}

function toRow(row: SearchAnalyticsRow, dimensions: string[]): BreakdownRow {
  const out: BreakdownRow = metrics(row);
  dimensions.forEach((dimension, i) => {
    out[dimension === 'page' ? 'page' : 'group'] = row.keys[i] ?? '';
  });
  return out;
}

async function requestDay(input: BreakdownPullInput, kind: BreakdownKind, date: string): Promise<BreakdownRow[]> {
  const rows: BreakdownRow[] = [];
  for (let i = 0; i < MAX_REQUESTS_PER_DAY_AND_KIND; i += 1) {
    const part = await input.client.querySearchAnalytics({
      ...REQUESTS[kind],
      siteUrl: input.siteUrl,
      startDate: date,
      endDate: date,
      startRow: i * SCROLL_ROW_LIMIT,
      rowLimit: SCROLL_ROW_LIMIT,
    });
    part.forEach((row) => rows.push(toRow(row, REQUESTS[kind].dimensions)));
    if (part.length < SCROLL_ROW_LIMIT) {
      break;
    }
  }
  return rows;
}

function stateId(instanceId: string, kind: BreakdownKind): string {
  return `${instanceId}:${kind}`;
}

export function getBreakdownState(
  store: IStoreService,
  instanceId: string,
  kind: BreakdownKind,
): BreakdownState {
  const doc = store.get(SEO_PULL_STATE_COLLECTION, stateId(instanceId, kind));
  return {
    dataThrough: typeof doc?.dataThrough === 'string' ? doc.dataThrough : null,
    error: typeof doc?.error === 'string' ? doc.error : null,
  };
}

function shiftDate(date: string, days: number): string {
  return formatIsoDate(addDays(parseIsoDate(date), days));
}

export interface DataDates {
  /** The first day of the last 90 for which Google has data. */
  first: string | null;
  last: string | null;
}

export function getDataDates(store: IStoreService, instanceId: string): DataDates {
  const doc = store.get(SEO_PULL_STATE_COLLECTION, `${instanceId}:dates`);
  return {
    first: typeof doc?.first === 'string' ? doc.first : null,
    last: typeof doc?.last === 'string' ? doc.last : null,
  };
}

/** An empty day can mean no traffic or no data yet, so this asks which days Google has. */
async function pullDataDates(input: BreakdownPullInput): Promise<string> {
  const { client, store, instanceId, workspaceId, siteUrl, dataThrough } = input;
  const rows = await client.querySearchAnalytics({
    siteUrl,
    startDate: shiftDate(dataThrough, -KEEP_DAYS),
    endDate: dataThrough,
    startRow: 0,
    rowLimit: SCROLL_ROW_LIMIT,
    dimensions: ['date'],
    searchType: 'web',
  });
  const dates = rows
    .map((row) => row.keys[0] ?? '')
    .filter((date) => date <= dataThrough)
    .sort();
  const newest = dates[dates.length - 1];
  const last = newest && newest >= shiftDate(dataThrough, -MAX_DAYS_LATE) ? newest : dataThrough;
  store.put(SEO_PULL_STATE_COLLECTION, {
    id: `${instanceId}:dates`,
    workspaceId,
    instanceId,
    first: dates[0] ?? null,
    last,
  });
  return last;
}

function isQuotaError(cause: unknown): boolean {
  const { status, code, message } = (cause ?? {}) as Record<string, unknown>;
  return status === 429 || Number(code) === 429 || /quota|rate limit/i.test(String(message));
}

function errorText(cause: unknown): string {
  return (cause instanceof Error ? cause.message : String(cause)).slice(0, 200);
}

function deleteDays(store: IStoreService, instanceId: string, before?: string): void {
  store
    .find(SEO_SEARCH_BREAKDOWNS_COLLECTION, {
      instanceId,
      filters: before ? [{ path: 'date', op: 'lt', value: before }] : [],
    })
    .forEach((doc) => store.delete(SEO_SEARCH_BREAKDOWNS_COLLECTION, doc.id));
}

/** Another property is another site, so nothing of the old one may stay. */
function forgetOtherProperty({ store, instanceId, siteUrl }: BreakdownPullInput): void {
  for (const kind of BREAKDOWN_KINDS) {
    const state = store.get(SEO_PULL_STATE_COLLECTION, stateId(instanceId, kind));
    if (state && state.property !== siteUrl) {
      store.delete(SEO_PULL_STATE_COLLECTION, state.id);
      store.delete(SEO_PULL_STATE_COLLECTION, `${instanceId}:dates`);
      deleteDays(store, instanceId);
    }
  }
}

function saveState(
  { store, instanceId, workspaceId, siteUrl }: BreakdownPullInput,
  kind: BreakdownKind,
  { dataThrough, error }: BreakdownState,
): void {
  store.put(SEO_PULL_STATE_COLLECTION, {
    id: stateId(instanceId, kind),
    workspaceId,
    instanceId,
    property: siteUrl,
    dataThrough,
    lastPullAt: new Date().toISOString(),
    error,
  });
}

/** Returns what went wrong, if anything. */
async function pullKind(input: BreakdownPullInput, kind: BreakdownKind): Promise<unknown> {
  const { store, instanceId, workspaceId, dataThrough } = input;
  let through = getBreakdownState(store, instanceId, kind).dataThrough;

  const firstDay = shiftDate(dataThrough, 1 - BREAKDOWN_FIRST_RUN_DAYS);
  const overlap = through ? shiftDate(through, -INCREMENTAL_OVERLAP_DAYS) : firstDay;
  try {
    // Oldest day first, so after a failure the next pull goes on where this one stopped.
    for (
      let date = overlap > firstDay ? overlap : firstDay;
      date <= dataThrough;
      date = shiftDate(date, 1)
    ) {
      const rows = await requestDay(input, kind, date);
      store.put(SEO_SEARCH_BREAKDOWNS_COLLECTION, {
        id: `${stateId(instanceId, kind)}:${date}`,
        workspaceId,
        instanceId,
        kind,
        date,
        rows,
      });
      through = through && through > date ? through : date;
      // After each day, so the state is right even when the app stops halfway.
      saveState(input, kind, { dataThrough: through, error: null });
    }
    if (kind === 'appearance') {
      await pullAppearancePages(input);
    }
    return null;
  } catch (cause) {
    saveState(input, kind, { dataThrough: through, error: errorText(cause) });
    return cause;
  }
}

/** Search appearance cannot be combined with pages, so each type needs a request of its own. */
async function pullAppearancePages(input: BreakdownPullInput): Promise<void> {
  const { client, store, instanceId, workspaceId, siteUrl, dataThrough } = input;
  const startDate = shiftDate(dataThrough, 1 - APPEARANCE_WINDOW_DAYS);
  const impressions = new Map<string, number>();
  for (const row of loadDays(store, instanceId, 'appearance', startDate, dataThrough).rows) {
    impressions.set(row.group ?? '', (impressions.get(row.group ?? '') ?? 0) + row.impressions);
  }
  const types = [...impressions]
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_APPEARANCE_TYPES)
    .map(([type]) => type);
  const result: AppearancePages[] = [];
  for (const type of types) {
    const rows = await client.querySearchAnalytics({
      siteUrl,
      startDate,
      endDate: dataThrough,
      startRow: 0,
      rowLimit: MAX_APPEARANCE_PAGES,
      dimensions: ['page'],
      searchType: 'web',
      searchAppearance: type,
    });
    result.push({ type, pages: rows.map((row) => ({ page: row.keys[0] ?? '', ...metrics(row) })) });
  }
  store.put(SEO_SEARCH_BREAKDOWNS_COLLECTION, {
    id: `${instanceId}:appearance-pages`,
    workspaceId,
    instanceId,
    kind: 'appearance-pages',
    date: dataThrough,
    types: result,
  });
}

/** Pulls the four breakdowns. One that fails does not stop the others, unless the quota is used up. */
export async function pullSearchBreakdowns(input: BreakdownPullInput): Promise<void> {
  forgetOtherProperty(input);
  let stop: unknown = null;
  let dataThrough = input.dataThrough;
  try {
    dataThrough = await pullDataDates(input);
  } catch (cause) {
    stop = cause;
  }
  for (const kind of BREAKDOWN_KINDS) {
    if (stop) {
      const { dataThrough: through } = getBreakdownState(input.store, input.instanceId, kind);
      saveState(input, kind, { dataThrough: through, error: errorText(stop) });
      continue;
    }
    const cause = await pullKind({ ...input, dataThrough }, kind);
    if (isQuotaError(cause)) {
      stop = cause;
    }
  }
  deleteDays(input.store, input.instanceId, shiftDate(dataThrough, -KEEP_DAYS));
}

/** The rows of a period, and for how many of its days there is an answer from Google. */
export function loadDays(
  store: IStoreService,
  instanceId: string,
  kind: BreakdownKind,
  startDate: string,
  endDate: string,
): { rows: BreakdownRow[]; days: number } {
  const days: BreakdownRow[][] = [];
  for (let date = startDate; date <= endDate; date = shiftDate(date, 1)) {
    const doc = store.get(
      SEO_SEARCH_BREAKDOWNS_COLLECTION,
      `${stateId(instanceId, kind)}:${date}`,
    );
    if (doc) {
      days.push(doc.rows as BreakdownRow[]);
    }
  }
  return { rows: days.flat(), days: days.length };
}

export function loadAppearancePages(store: IStoreService, instanceId: string): AppearancePages[] {
  const doc = store.get(SEO_SEARCH_BREAKDOWNS_COLLECTION, `${instanceId}:appearance-pages`);
  return (doc?.types ?? []) as AppearancePages[];
}
