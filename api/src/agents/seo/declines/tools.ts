import type { IStoreService, PackToolDefinition } from '../../../core/sdk';
import { pagesExcludedFromControl } from '../evaluator/control';
import { readMeasurementThresholds } from '../evaluator/thresholds';
import { addDays, formatIsoDate, parseIsoDate } from '../search-console/dates';
import { getPullState, maxStoredRankingDate } from '../search-console/rankings-store';
import { SEO_RANKINGS_COLLECTION } from '../search-console/types';
import { findDeclines, pageKey, type Comparison, type PeriodRow } from './find-declines';

const DEFAULT_WEEKS = 4;
const MAX_WEEKS = 26;
/** 52 whole weeks, so that both periods have the same days of the week. */
const YEAR_DAYS = 364;
/** The platform cuts an answer at 2,000 characters. */
const MAX_ANSWER_LENGTH = 1900;
/** More never fit in an answer. */
const MAX_PAGES = 10;
const MAX_MOVED = 3;

interface Period {
  start: string;
  end: string;
}

function shift(period: Period, days: number): Period {
  const move = (date: string): string => formatIsoDate(addDays(parseIsoDate(date), days));
  return { start: move(period.start), end: move(period.end) };
}

function loadPeriod(store: IStoreService, instanceId: string, period: Period): PeriodRow[] {
  return store
    .find(SEO_RANKINGS_COLLECTION, {
      instanceId,
      filters: [
        { path: 'date', op: 'gte', value: period.start },
        { path: 'date', op: 'lte', value: period.end },
      ],
    })
    .map((row) => ({
      page: String(row.page ?? ''),
      query: String(row.query ?? ''),
      clicks: Number(row.clicks ?? 0),
      impressions: Number(row.impressions ?? 0),
      position: Number(row.position ?? 0),
    }));
}

/** Keys of the pages with a pushed change between two days. */
function changedPages(store: IStoreService, workspaceId: string, { start, end }: Period): Set<string> {
  const pages = pagesExcludedFromControl({
    store,
    workspaceId,
    baselineStart: start,
    baselineEnd: end,
    windowStart: start,
    windowEnd: end,
  });
  return new Set([...pages].map(pageKey));
}

/** Keys of the pages with a pushed change that is not complete. */
function pagesUnderObservation(store: IStoreService, workspaceId: string): string[] {
  return store
    .find('changes', { workspaceId, filters: [{ path: 'state', op: 'neq', value: 'complete' }] })
    .filter((change) => change.pushed === true)
    .flatMap((change) => (Array.isArray(change.targets) ? change.targets : []))
    .map((target) => pageKey(String(target)));
}

/** Clicks of some pages in one period. A page without any row is missing. */
function clicksOf(rows: PeriodRow[], keys: ReadonlySet<string>): Map<string, number> {
  const clicks = new Map<string, number>();
  for (const row of rows) {
    const key = pageKey(row.page);
    if (keys.has(key)) {
      clicks.set(key, (clicks.get(key) ?? 0) + row.clicks);
    }
  }
  return clicks;
}

export const declineTools: PackToolDefinition[] = [
  {
    name: 'rankings_declines',
    description:
      'Find existing pages that lose search clicks, impressions or position, more than the rest of the site, with the queries behind it. Compares the last weeks in the Search Console data with the weeks before, or with the same weeks last year. Leaves out pages that changed recently and pages with too few impressions, and names pages whose searches moved to another page of the site.',
    readOnly: true,
    shareable: true,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        weeks: { type: 'integer', minimum: 1, maximum: MAX_WEEKS, default: DEFAULT_WEEKS },
        compareWith: { type: 'string', enum: ['weeks_before', 'last_year'], default: 'weeks_before' },
        skip: { type: 'integer', minimum: 0, default: 0 },
      },
    },
    handler: async (ctx, input) => {
      const { weeks = DEFAULT_WEEKS, compareWith = 'weeks_before', skip = 0 } = input as {
        weeks?: number;
        compareWith?: string;
        skip?: number;
      };
      if (!Number.isInteger(weeks) || weeks < 1 || weeks > MAX_WEEKS) {
        throw new Error(`weeks must be a whole number from 1 to ${MAX_WEEKS}`);
      }
      if (!['weeks_before', 'last_year'].includes(compareWith)) {
        throw new Error('compareWith must be weeks_before or last_year');
      }
      if (!Number.isInteger(skip) || skip < 0) {
        throw new Error('skip must be a whole number from 0');
      }
      const { store, instanceId, workspaceId } = ctx;
      const lastRow = maxStoredRankingDate(store, instanceId);
      const dataFrom = store.find(SEO_RANKINGS_COLLECTION, {
        instanceId,
        sort: [{ path: 'date', direction: 'asc' }],
        limit: 1,
      })[0]?.date;
      if (!lastRow || typeof dataFrom !== 'string') {
        return { problem: 'There is no Search Console data yet.' };
      }

      // Days without any row at the end count: a site that vanished has none.
      const pulled = getPullState(store, instanceId).dataThrough ?? lastRow;
      const end = pulled > lastRow ? pulled : lastRow;
      const days = weeks * 7;
      const now = { start: formatIsoDate(addDays(parseIsoDate(end), 1 - days)), end };
      const lastYear = shift(now, -YEAR_DAYS);
      const before = compareWith === 'last_year' ? lastYear : shift(now, -days);
      if (dataFrom > before.start) {
        return {
          problem: `Not enough data: comparing needs ${before.start}, and the data starts on ${dataFrom}. Use fewer weeks${compareWith === 'last_year' ? ' or weeks_before' : ''}.`,
          dataThrough: end,
        };
      }

      const thresholds = readMeasurementThresholds(store, instanceId);
      const { site, declines, moved, ...counts } = findDeclines({
        before: loadPeriod(store, instanceId, before),
        now: loadPeriod(store, instanceId, now),
        thresholds,
        recentlyChanged: new Set([
          ...changedPages(store, workspaceId, now),
          ...pagesUnderObservation(store, workspaceId),
        ]),
        changed: changedPages(store, workspaceId, { start: before.start, end }),
      });

      let pages: Record<string, unknown>[] = declines
        .slice(skip, skip + MAX_PAGES)
        .map((decline) => ({ ...decline }));
      // A drop against the weeks before can be a season, so show the clicks of a year ago.
      const beforeLastYear = shift(before, -YEAR_DAYS);
      if (compareWith === 'weeks_before' && dataFrom <= beforeLastYear.start && pages.length > 0) {
        const keys = new Set(pages.map(({ page }) => pageKey(String(page))));
        const [clicksBefore, clicksNow] = [beforeLastYear, lastYear].map((period) =>
          clicksOf(loadPeriod(store, instanceId, period), keys),
        );
        pages = pages.map((page) => {
          const key = pageKey(String(page.page));
          const known = clicksBefore!.has(key) || clicksNow!.has(key);
          const clicks: Comparison | null = known
            ? { before: clicksBefore!.get(key) ?? 0, now: clicksNow!.get(key) ?? 0 }
            : null;
          return { ...page, lastYear: clicks };
        });
      }

      const answer = (shown: Record<string, unknown>[]): Record<string, unknown> => ({
        now,
        before,
        site,
        ...counts,
        decliningPages: declines.length,
        movedPages: moved.length,
        ...(moved.length > 0 ? { moved: moved.slice(0, MAX_MOVED) } : {}),
        shownPages: shown.length,
        pages: shown,
      });
      const fits = (shown: Record<string, unknown>[]): boolean =>
        JSON.stringify(answer(shown)).length <= MAX_ANSWER_LENGTH;
      let count = Math.min(1, pages.length);
      while (count < pages.length && fits(pages.slice(0, count + 1))) {
        count += 1;
      }
      const shown = pages.slice(0, count);
      return answer(fits(shown) ? shown : shown.map((page) => ({ ...page, queries: 'too long to show' })));
    },
  },
];
