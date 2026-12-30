import type { IStoreService, PackToolDefinition } from '../../../core/sdk';
import { pagesExcludedFromControl } from '../evaluator/control';
import { readMeasurementThresholds } from '../evaluator/thresholds';
import { normalizePageUrl } from '../experience/path-normalize';
import { addDays, formatIsoDate, parseIsoDate } from '../search-console/dates';
import { maxStoredRankingDate } from '../search-console/rankings-store';
import { SEO_RANKINGS_COLLECTION } from '../search-console/types';
import { findDeclines, type PeriodRow } from './find-declines';

const DEFAULT_WEEKS = 4;
const MAX_WEEKS = 26;
/** 52 whole weeks, so that both periods have the same days of the week. */
const YEAR_DAYS = 364;
/** The platform cuts an answer at 2,000 characters. */
const MAX_ANSWER_LENGTH = 1900;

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

/** One spelling for an address, because targets are written by hand. */
function pageKey(url: string): string {
  try {
    return normalizePageUrl(url);
  } catch {
    return url;
  }
}

function observedPages(store: IStoreService, workspaceId: string): Set<string> {
  return new Set(
    store
      .find('changes', { workspaceId, filters: [{ path: 'state', op: 'neq', value: 'complete' }] })
      .filter((change) => change.pushed === true && change.state !== 'draft')
      .flatMap((change) => (Array.isArray(change.targets) ? change.targets : []))
      .map((target) => pageKey(String(target))),
  );
}

export const declineTools: PackToolDefinition[] = [
  {
    name: 'rankings_declines',
    description:
      'Find existing pages that lose search clicks, impressions or position, more than the rest of the site, with the queries behind it. Compares the last weeks in the Search Console data with the weeks before, or with the same weeks last year. Leaves out pages with a change under observation or too few impressions.',
    readOnly: true,
    shareable: true,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        weeks: { type: 'integer', minimum: 1, maximum: MAX_WEEKS, default: DEFAULT_WEEKS },
        compareWith: { type: 'string', enum: ['weeks_before', 'last_year'], default: 'weeks_before' },
      },
    },
    handler: async (ctx, input) => {
      const { weeks = DEFAULT_WEEKS, compareWith = 'weeks_before' } = input as {
        weeks?: number;
        compareWith?: string;
      };
      if (!Number.isInteger(weeks) || weeks < 1 || weeks > MAX_WEEKS) {
        throw new Error(`weeks must be a whole number from 1 to ${MAX_WEEKS}`);
      }
      if (!['weeks_before', 'last_year'].includes(compareWith)) {
        throw new Error('compareWith must be weeks_before or last_year');
      }
      const { store, instanceId, workspaceId } = ctx;
      const dataThrough = maxStoredRankingDate(store, instanceId);
      const dataFrom = store.find(SEO_RANKINGS_COLLECTION, {
        instanceId,
        sort: [{ path: 'date', direction: 'asc' }],
        limit: 1,
      })[0]?.date;
      if (!dataThrough || typeof dataFrom !== 'string') {
        return { problem: 'There is no Search Console data yet.' };
      }

      const days = weeks * 7;
      const now = {
        start: formatIsoDate(addDays(parseIsoDate(dataThrough), 1 - days)),
        end: dataThrough,
      };
      const lastYear = shift(now, -YEAR_DAYS);
      const before = compareWith === 'last_year' ? lastYear : shift(now, -days);
      if (dataFrom > before.start) {
        return {
          problem: `Not enough data: comparing needs ${before.start}, and the data starts on ${dataFrom}. Use fewer weeks${compareWith === 'last_year' ? ' or weeks_before' : ''}.`,
          dataThrough,
        };
      }

      const changed = new Set(
        [
          ...pagesExcludedFromControl({
            store,
            workspaceId,
            baselineStart: before.start,
            baselineEnd: before.end,
            windowStart: now.start,
            windowEnd: now.end,
          }),
        ].map(pageKey),
      );
      const observed = observedPages(store, workspaceId);
      const thresholds = readMeasurementThresholds(store, instanceId);
      const { declines, ...counts } = findDeclines({
        before: loadPeriod(store, instanceId, before),
        now: loadPeriod(store, instanceId, now),
        thresholds,
        isObserved: (page) => observed.has(pageKey(page)),
        isChanged: (page) => changed.has(pageKey(page)),
      });

      // The weeks before can hide a season, so show the same weeks of last year too.
      const yearRows =
        compareWith === 'weeks_before' && dataFrom <= lastYear.start && declines.length > 0
          ? loadPeriod(store, instanceId, lastYear)
          : null;
      const pages = declines.map((decline) => {
        const own = yearRows?.filter(({ page }) => page === decline.page);
        return own
          ? {
              ...decline,
              lastYear: {
                clicks: own.reduce((sum, row) => sum + row.clicks, 0),
                impressions: own.reduce((sum, row) => sum + row.impressions, 0),
              },
            }
          : decline;
      });

      const answer = (count: number): Record<string, unknown> => ({
        now,
        before,
        ...(yearRows ? { lastYear } : {}),
        rule: `Worse than the rest of the site by over ${thresholds.clicksDropPercentBeyondControl}% of clicks or impressions, or ${thresholds.positionWorsenBeyondControl} positions, from at least ${thresholds.minImpressionsInWindow} impressions`,
        ...counts,
        decliningPages: declines.length,
        shownPages: count,
        pages: pages.slice(0, count),
      });
      let count = pages.length;
      while (count > 1 && JSON.stringify(answer(count)).length > MAX_ANSWER_LENGTH) {
        count -= 1;
      }
      return answer(count);
    },
  },
];
