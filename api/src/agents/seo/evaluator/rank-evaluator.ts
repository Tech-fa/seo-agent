import type {
  PackChangeContext,
  PackChangeVerdictOutcome,
  PackEvaluator,
} from '../../../core/sdk';
import { getPullState } from '../search-console/rankings-store';
import {
  findPageRows,
  findQueryRows,
  hiddenShare,
  totalsSource,
  type DateRange,
  type TotalsSource,
} from '../search-console/totals';
import {
  computeBaseline,
  pageUrlFromChange,
} from './baseline';
import {
  controlTotalsForRange,
  pagesExcludedFromControl,
} from './control';
import { buildRankEvidence } from './evidence';
import {
  aggregateByQuery,
  aggregateRankingsRows,
  dailySeriesFromRows,
  toQueryMetrics,
} from './metrics';
import { readMeasurementThresholds } from './thresholds';
import type { PeriodTotals, QueryEvidence, SeoRankBaseline } from './types';
import { clicksForPageQuery, topCompetingPage } from './competitors';
import { verdictForNewPage, verdictForPageChange } from './verdict';
import { checkChangeLive } from './live-check';
import {
  computeObservationWindow,
  firstCrawlAfterLive,
  windowDateRange,
} from './window';

function baselineFromChange(ctx: PackChangeContext): SeoRankBaseline | undefined {
  const stored = ctx.change.baseline as unknown as SeoRankBaseline | undefined;
  if (!stored) {
    return undefined;
  }
  const page = pageUrlFromChange(ctx.change);
  if (stored.page === page) {
    return stored;
  }
  // Stored before addresses were brought into the full form, so its rows were not found.
  return computeBaseline({
    store: ctx.store,
    instanceId: ctx.instanceId,
    page,
    kind: stored.kind,
    commitAt: stored.commitAt,
  });
}

/** One source for baseline and window alike, so that the two can be compared. */
function pagePeriodTotals(params: {
  store: PackChangeContext['store'];
  instanceId: string;
  page: string;
  range: DateRange;
  source: TotalsSource;
  queryFilter: string[];
}): { total: PeriodTotals; byQuery: Map<string, PeriodTotals>; visibleClicks: number } {
  const { store, instanceId, page, range, source, queryFilter } = params;
  const queryRows = findQueryRows(store, instanceId, range, { page });
  const scoped =
    queryFilter.length > 0
      ? queryRows.filter((r) => queryFilter.includes(String(r.query ?? '')))
      : queryRows;
  return {
    total: aggregateRankingsRows(
      source === 'totals' ? findPageRows(store, instanceId, range, source, page) : scoped,
    ),
    byQuery: aggregateByQuery(scoped),
    visibleClicks: aggregateRankingsRows(queryRows).clicks,
  };
}

async function buildVerdict(
  ctx: PackChangeContext,
  kind: 'page' | 'newPage',
): Promise<PackChangeVerdictOutcome> {
  const baseline = baselineFromChange(ctx);
  if (!ctx.change.window || !baseline) {
    return 'inconclusive';
  }
  const { propertyChangedAt } = getPullState(ctx.store, ctx.instanceId);
  if (propertyChangedAt && propertyChangedAt > baseline.commitAt) {
    // The days before the change were measured on another property, which cannot be compared.
    return 'inconclusive';
  }
  const { start: windowStart, end: windowEnd } = windowDateRange(
    ctx.change.window,
  );
  const { start: baselineStart, end: baselineEnd } = {
    start: baseline.baselineStart,
    end: baseline.baselineEnd,
  };
  const thresholds = readMeasurementThresholds(ctx.store, ctx.instanceId);
  const excluded = pagesExcludedFromControl({
    store: ctx.store,
    workspaceId: ctx.workspaceId,
    baselineStart,
    baselineEnd,
    windowStart,
    windowEnd,
  });
  excluded.add(baseline.page);

  const source = totalsSource(ctx.store, ctx.instanceId, baselineStart);
  // A new page is judged by the clicks other pages lose on its queries, so its
  // control has to come from query rows too.
  const controlSource = kind === 'newPage' ? 'queries' : source;
  const baselineRange = { start: baselineStart, end: baselineEnd };
  const windowRange = { start: windowStart, end: windowEnd };
  const controlTotals = (range: DateRange): PeriodTotals =>
    controlTotalsForRange({
      store: ctx.store,
      instanceId: ctx.instanceId,
      startDate: range.start,
      endDate: range.end,
      excludePages: excluded,
      source: controlSource,
    });
  const controlBaseline = controlTotals(baselineRange);
  const controlWindow = controlTotals(windowRange);

  const page = {
    store: ctx.store,
    instanceId: ctx.instanceId,
    page: baseline.page,
    source,
    queryFilter: baseline.trackedQueryStrings,
  };
  const pageBaseline = pagePeriodTotals({ ...page, range: baselineRange });
  const pageWindow = pagePeriodTotals({ ...page, range: windowRange });

  const perQuery: QueryEvidence[] = baseline.queries.map((q) => {
    const windowMetrics = pageWindow.byQuery.get(q.query) ?? {
      clicks: 0,
      impressions: 0,
      position: 0,
    };
    return {
      query: q.query,
      baseline: {
        query: q.query,
        clicks: q.clicks,
        impressions: q.impressions,
        position: q.position,
      },
      window: toQueryMetrics(q.query, windowMetrics),
      clicks: windowMetrics.clicks,
      impressions: windowMetrics.impressions,
      position: windowMetrics.position,
    };
  });

  const dailySeries = dailySeriesFromRows(
    findPageRows(
      ctx.store,
      ctx.instanceId,
      { start: baselineStart, end: windowEnd },
      source,
      baseline.page,
    ),
  );

  const existingPages =
    kind === 'newPage'
      ? baseline.trackedQueryStrings
          .map((query) => {
            const page = topCompetingPage({
              store: ctx.store,
              instanceId: ctx.instanceId,
              query,
              excludePage: baseline.page,
              start: baselineStart,
              end: baselineEnd,
            });
            if (!page) {
              return null;
            }
            return {
              page,
              baselineClicks: clicksForPageQuery({
                store: ctx.store,
                instanceId: ctx.instanceId,
                page,
                query,
                start: baselineStart,
                end: baselineEnd,
              }),
              windowClicks: clicksForPageQuery({
                store: ctx.store,
                instanceId: ctx.instanceId,
                page,
                query,
                start: windowStart,
                end: windowEnd,
              }),
            };
          })
          .filter(
            (row): row is { page: string; baselineClicks: number; windowClicks: number } =>
              row !== null,
          )
      : [];

  const verdict =
    kind === 'newPage'
      ? verdictForNewPage({
          queries: baseline.trackedQueryStrings,
          existingPages,
          controlBaselineClicks: controlBaseline.clicks,
          controlWindowClicks: controlWindow.clicks,
          thresholds,
          windowImpressions: pageWindow.total.impressions,
        })
      : verdictForPageChange({
          pageBaseline: pageBaseline.total,
          pageWindow: pageWindow.total,
          controlBaseline,
          controlWindow,
          thresholds,
        });

  const evidence = buildRankEvidence({
    baseline,
    perQuery,
    dailySeries,
    control: { baseline: controlBaseline, window: controlWindow },
    page: { baseline: pageBaseline.total, window: pageWindow.total },
    source: { page: source, control: controlSource },
    hiddenClickShare:
      source === 'totals'
        ? {
            baseline: hiddenShare(pageBaseline.total.clicks, pageBaseline.visibleClicks),
            window: hiddenShare(pageWindow.total.clicks, pageWindow.visibleClicks),
          }
        : undefined,
    verdict,
  });

  return { verdict, evidence };
}

function createRankEvaluator(kind: 'page' | 'newPage'): PackEvaluator {
  return {
    changeKind: kind,
    liveCheckIntervalMinutes: 15,
    liveTimeoutHours: 48,
    revertActionTypeId: 'change.revert',
    baseline: async (ctx) => {
      const page = pageUrlFromChange(ctx.change);
      const record = ctx.store.get('changes', ctx.changeId);
      const commitAt =
        typeof record?.recordedAt === 'string'
          ? record.recordedAt
          : new Date().toISOString();
      const baseline = computeBaseline({
        store: ctx.store,
        instanceId: ctx.instanceId,
        page,
        kind,
        commitAt,
      });
      return baseline as unknown as Record<string, unknown>;
    },
    isLive: async (ctx) => {
      const page = pageUrlFromChange(ctx.change);
      return checkChangeLive({
        store: ctx.store,
        instanceId: ctx.instanceId,
        changeId: ctx.changeId,
        kind,
        url: page,
      });
    },
    window: async (ctx) => {
      const page = pageUrlFromChange(ctx.change);
      const liveAt = ctx.change.liveAt ?? new Date().toISOString();
      // The store keeps the latest crawl only, so the first one is remembered on the change.
      const firstCrawl =
        ctx.change.window?.firstCrawlAt ??
        firstCrawlAfterLive({
          store: ctx.store,
          instanceId: ctx.instanceId,
          pageUrl: page,
          liveAtIso: liveAt,
        });
      return computeObservationWindow({
        liveAtIso: liveAt,
        firstCrawlAtIso: firstCrawl,
      });
    },
    verdict: async (ctx) => buildVerdict(ctx, kind),
  };
}

export const seoPageRankEvaluator = createRankEvaluator('page');
export const seoNewPageRankEvaluator = createRankEvaluator('newPage');