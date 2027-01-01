import type { PackToolContext, PackToolDefinition } from '../../../core/sdk';
import {
  getBreakdownState,
  getDataDates,
  loadAppearancePages,
  loadDays,
  type BreakdownKind,
  type BreakdownRow,
} from './breakdowns';
import { createBrandMatcher } from './brand';
import { findCanonicalDifferences } from './canonical-choice';
import { addDays, formatIsoDate, parseIsoDate } from './dates';
import { getPullState } from './rankings-store';
import {
  appearanceReport,
  clicksTrend,
  findQueriesCloseToTop,
  findWeakMobilePages,
  MIN_IMPRESSIONS_CLOSE_TO_TOP,
  MIN_IMPRESSIONS_PER_DEVICE,
  totals,
  totalsBy,
} from './search-reports';
import {
  SEO_INDEX_STATE_COLLECTION,
  SEO_RANKINGS_COLLECTION,
  type SeoRankingRow,
} from './types';

const WINDOW_DAYS = 28;
/** The agent sees the first 2,000 characters of an answer. */
export const MAX_ANSWER_LENGTH = 1900;

interface Period {
  startDate: string;
  endDate: string;
}

function periodsUntil(dataThrough: string): { current: Period; previous: Period } {
  const back = (days: number): string => formatIsoDate(addDays(parseIsoDate(dataThrough), -days));
  return {
    current: { startDate: back(WINDOW_DAYS - 1), endDate: dataThrough },
    previous: { startDate: back(2 * WINDOW_DAYS - 1), endDate: back(WINDOW_DAYS) },
  };
}

function freshness(dataThrough: string | null): { dataThrough: string | null; freshnessNote: string } {
  return {
    dataThrough,
    freshnessNote: dataThrough
      ? `Search Console data is through ${dataThrough} (typically 2–3 days behind).`
      : 'No Search Console data has been pulled yet.',
  };
}

/** Leaves out rows at the end until the agent can read the whole answer. */
function withRows<T>(answer: Record<string, unknown>, name: string, all: T[], input: unknown): Record<string, unknown> {
  const { offset = 0, limit = 20 } = input as { offset?: number; limit?: number };
  const rows = all.slice(offset, offset + limit);
  for (;;) {
    const next = offset + rows.length;
    const result = {
      ...answer,
      total: all.length,
      ...(next < all.length ? { nextOffset: next } : {}),
      [name]: rows,
    };
    if (rows.length <= 1 || JSON.stringify(result).length <= MAX_ANSWER_LENGTH) {
      return result;
    }
    rows.pop();
  }
}

const listInput = {
  type: 'object',
  additionalProperties: false,
  properties: {
    limit: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
    offset: { type: 'integer', minimum: 0, default: 0 },
  },
};

interface Breakdown {
  /** Goes at the start of the answer. */
  about: Record<string, unknown>;
  current: BreakdownRow[];
  previous: BreakdownRow[];
  /** There is data for both periods, from their first day on. */
  canCompare: boolean;
}

const CANNOT_COMPARE = 'The data does not cover the 28 days before, so there is no comparison.';

function hasDataSince(ctx: PackToolContext, date: string): boolean {
  const { first } = getDataDates(ctx.store, ctx.instanceId);
  return first !== null && first <= date;
}

function loadBreakdown(ctx: PackToolContext, kind: BreakdownKind, isCompared = false): Breakdown {
  const { dataThrough, error } = getBreakdownState(ctx.store, ctx.instanceId, kind);
  const problem = error ? { lastPullFailed: error } : {};
  if (!dataThrough) {
    return { about: { ...freshness(null), ...problem }, current: [], previous: [], canCompare: false };
  }
  const periods = periodsUntil(dataThrough);
  const load = ({ startDate, endDate }: Period): ReturnType<typeof loadDays> =>
    loadDays(ctx.store, ctx.instanceId, kind, startDate, endDate);
  const current = load(periods.current);
  const previous = isCompared ? load(periods.previous) : { rows: [], days: 0 };
  const canCompare =
    current.days === WINDOW_DAYS &&
    previous.days === WINDOW_DAYS &&
    hasDataSince(ctx, periods.previous.startDate);
  return {
    about: {
      ...freshness(dataThrough),
      ...problem,
      ...periods.current,
      ...(current.days < WINDOW_DAYS ? { daysWithData: current.days } : {}),
      ...(current.rows.length === 0 ? { note: 'Google has no data of this kind for the period.' } : {}),
      ...(isCompared && current.rows.length > 0 && !canCompare ? { comparison: CANNOT_COMPARE } : {}),
    },
    current: current.rows,
    previous: previous.rows,
    canCompare,
  };
}

function loadRankings(ctx: PackToolContext, { startDate, endDate }: Period): SeoRankingRow[] {
  return ctx.store.find(SEO_RANKINGS_COLLECTION, {
    instanceId: ctx.instanceId,
    filters: [
      { path: 'date', op: 'gte', value: startDate },
      { path: 'date', op: 'lte', value: endDate },
    ],
  }) as unknown as SeoRankingRow[];
}

/** The last day of the stored queries for which Google had data. */
export function rankingsThrough(ctx: PackToolContext): string | null {
  const { dataThrough = null } = getPullState(ctx.store, ctx.instanceId);
  const { last } = getDataDates(ctx.store, ctx.instanceId);
  return dataThrough && last && last < dataThrough ? last : dataThrough;
}

function brandMatcher(ctx: PackToolContext): ReturnType<typeof createBrandMatcher> {
  const settings = ctx.store.get('instances', ctx.instanceId)?.settings as
    | { brandWords?: unknown }
    | undefined;
  return createBrandMatcher(settings?.brandWords);
}

const readOnly = { readOnly: true, shareable: true } as const;

export const searchReportTools: PackToolDefinition[] = [
  {
    ...readOnly,
    name: 'search_devices',
    description: `Search clicks on mobile, desktop and tablet in the last 28 days, and the pages that do clearly worse on mobile than the rest of the site does. Only pages with at least ${MIN_IMPRESSIONS_PER_DEVICE} impressions on both are compared.`,
    inputSchema: listInput,
    handler: async (ctx, input) => {
      const { about, current } = loadBreakdown(ctx, 'device');
      const { compared, weak } = findWeakMobilePages(current);
      return withRows(
        {
          ...about,
          devices: totalsBy(current, (row) => row.group ?? ''),
          pagesCompared: compared,
          ...(compared < 2 && current.length > 0
            ? { comparison: 'Too little data to compare pages on mobile and desktop.' }
            : {}),
        },
        'weakOnMobile',
        weak,
        input,
      );
    },
  },
  {
    ...readOnly,
    name: 'search_countries',
    description:
      'Search clicks by country (ISO 3166-1 alpha-3 code, zzz is unknown) in the last 28 days and the 28 days before, with the share of all clicks. For a local business, compare them with the places it serves. Google counts per property here and per page in seo.search_devices, so the totals can differ.',
    inputSchema: listInput,
    handler: async (ctx, input) => {
      const { about, current, previous, canCompare } = loadBreakdown(ctx, 'country', true);
      const all = totals(current).clicks;
      const before = new Map(
        totalsBy(previous, (row) => row.group ?? '').map((row) => [row.key, row.clicks]),
      );
      const countries = totalsBy(current, (row) => row.group ?? '').map(({ key, ...row }) => ({
        country: key,
        ...row,
        shareOfClicks: all > 0 ? Number((row.clicks / all).toFixed(3)) : 0,
        ...(canCompare ? { previousClicks: before.get(key) ?? 0 } : {}),
      }));
      return withRows({ ...about, clicks: all }, 'countries', countries, input);
    },
  },
  {
    ...readOnly,
    name: 'search_appearance',
    description:
      'Results shown with rich features (search appearance) in the last 28 days and the 28 days before, with up to three pages for each. Shows whether added structured data is used. A result can count for several features.',
    inputSchema: listInput,
    handler: async (ctx, input) => {
      const { about, current, previous, canCompare } = loadBreakdown(ctx, 'appearance', true);
      const features = appearanceReport(
        current,
        previous,
        loadAppearancePages(ctx.store, ctx.instanceId),
      ).map(({ previousClicks, previousImpressions, pages, ...row }) => ({
        ...row,
        ...(canCompare ? { previousClicks, previousImpressions } : {}),
        pages: pages.slice(0, 3),
      }));
      return withRows(about, 'features', features, input);
    },
  },
  {
    ...readOnly,
    name: 'search_images',
    description:
      'Page totals from Google image search in the last 28 days. They are not part of the web search figures of the other tools.',
    inputSchema: listInput,
    handler: async (ctx, input) => {
      const { about, current } = loadBreakdown(ctx, 'image');
      const pages = totalsBy(current, (row) => row.page ?? '').map(({ key, ...row }) => ({
        page: key,
        ...row,
      }));
      return withRows({ ...about, imageSearch: totals(current) }, 'pages', pages, input);
    },
  },
  {
    ...readOnly,
    name: 'search_brand_split',
    description:
      'Search clicks from queries with and without the brand words from the settings, in the last 28 days and the 28 days before. Growth in non-brand clicks is the better sign that SEO is working.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} },
    handler: async (ctx) => {
      const isBrand = brandMatcher(ctx);
      const dataThrough = rankingsThrough(ctx);
      if (!isBrand) {
        return {
          ...freshness(dataThrough),
          note: 'No brand words are set. Ask the owner to add the names of the business to brandWords in the settings.',
        };
      }
      if (!dataThrough) {
        return freshness(null);
      }
      const periods = periodsUntil(dataThrough);
      const split = (period: Period): Record<string, unknown> & { nonBrandClicks: number } => {
        const rows = loadRankings(ctx, period);
        const brand = totals(rows.filter((row) => isBrand(row.query)));
        const nonBrand = totals(rows.filter((row) => !isBrand(row.query)));
        const all = loadDays(ctx.store, ctx.instanceId, 'device', period.startDate, period.endDate);
        return {
          ...period,
          brand,
          nonBrand,
          nonBrandClicks: nonBrand.clicks,
          daysWithData: new Set(rows.map((row) => row.date)).size,
          ...(all.days === WINDOW_DAYS
            ? {
                hiddenQueryClicks: Math.max(
                  0,
                  totals(all.rows).clicks - brand.clicks - nonBrand.clicks,
                ),
              }
            : {}),
        };
      };
      const { nonBrandClicks, ...current } = split(periods.current);
      const { nonBrandClicks: previousClicks, ...previous } = split(periods.previous);
      return {
        ...freshness(dataThrough),
        ...(hasDataSince(ctx, periods.previous.startDate)
          ? { nonBrandTrend: clicksTrend(nonBrandClicks, previousClicks) }
          : { comparison: CANNOT_COMPARE }),
        current,
        previous,
        hiddenQueryNote:
          'Google hides rare queries. Their clicks are in hiddenQueryClicks, when known, and in neither group.',
      };
    },
  },
  {
    ...readOnly,
    name: 'search_close_to_top',
    description: `Queries whose best page is at positions 4 to 10 with at least ${MIN_IMPRESSIONS_CLOSE_TO_TOP} impressions in the last 28 days, most searched first. They often need the least work.`,
    inputSchema: listInput,
    handler: async (ctx, input) => {
      const dataThrough = rankingsThrough(ctx);
      const period = dataThrough ? periodsUntil(dataThrough).current : null;
      const rows = period ? loadRankings(ctx, period) : [];
      return withRows(
        { ...freshness(dataThrough), ...period },
        'queries',
        findQueriesCloseToTop(rows, brandMatcher(ctx)),
        input,
      );
    },
  },
  {
    ...readOnly,
    name: 'search_canonicals',
    description:
      'Pages for which Google chose another canonical than the page declares, from the stored URL inspections. Uses no inspection quota. seo.index_report refreshes the inspections.',
    inputSchema: listInput,
    handler: async (ctx, input) => {
      const { property } = getPullState(ctx.store, ctx.instanceId);
      const docs = ctx.store.find(SEO_INDEX_STATE_COLLECTION, { instanceId: ctx.instanceId });
      const { inspected, differences } = findCanonicalDifferences(
        docs.filter((doc) => !property || doc.siteUrl === property).map((doc) => ({
          url: String(doc.url ?? ''),
          inspectedAt: String(doc.inspectedAt ?? ''),
          inspection: doc.inspection,
        })),
      );
      return withRows(
        {
          pagesInspected: inspected,
          note:
            inspected === 0
              ? 'No inspection with a canonical is stored yet. Run seo.index_report first.'
              : 'Each row is as fresh as its inspectedAt. Changing a canonical is for the owner.',
        },
        'differences',
        differences,
        input,
      );
    },
  },
];
