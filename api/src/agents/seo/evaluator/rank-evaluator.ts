import type {
  PackChangeContext,
  PackChangeVerdictOutcome,
  PackEvaluator,
} from '../../../core/sdk';
import { getPullState } from '../search-console/rankings-store';
import { SEO_RANKINGS_COLLECTION } from '../search-console/types';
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

function baselineFromChange(change: PackChangeContext['change']): SeoRankBaseline {
  return change.baseline as unknown as SeoRankBaseline;
}

function pagePeriodTotals(params: {
  store: PackChangeContext['store'];
  instanceId: string;
  page: string;
  start: string;
  end: string;
  queryFilter?: string[];
}): { total: PeriodTotals; byQuery: Map<string, PeriodTotals> } {
  const rows = params.store.find(SEO_RANKINGS_COLLECTION, {
    instanceId: params.instanceId,
    filters: [
      { path: 'page', op: 'eq', value: params.page },
      { path: 'date', op: 'gte', value: params.start },
      { path: 'date', op: 'lte', value: params.end },
    ],
    limit: 5000,
  });
  const scoped =
    params.queryFilter && params.queryFilter.length > 0
      ? rows.filter((r) => params.queryFilter!.includes(String(r.query ?? '')))
      : rows;
  const byAgg = aggregateByQuery(
    scoped as Array<{
      query?: unknown;
      clicks?: unknown;
      impressions?: unknown;
      position?: unknown;
    }>,
  );
  const byQuery = new Map<string, PeriodTotals>();
  let clicks = 0;
  let impressions = 0;
  let positionSum = 0;
  for (const [query, totals] of byAgg) {
    byQuery.set(query, {
      clicks: totals.clicks,
      impressions: totals.impressions,
      position: totals.position,
    });
    clicks += totals.clicks;
    impressions += totals.impressions;
    positionSum += totals.position * totals.impressions;
  }
  return {
    total: {
      clicks,
      impressions,
      position: impressions > 0 ? positionSum / impressions : 0,
    },
    byQuery,
  };
}

async function buildVerdict(
  ctx: PackChangeContext,
  kind: 'page' | 'newPage',
): Promise<PackChangeVerdictOutcome> {
  const baseline = baselineFromChange(ctx.change);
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

  const controlBaseline = controlTotalsForRange({
    store: ctx.store,
    instanceId: ctx.instanceId,
    startDate: baselineStart,
    endDate: baselineEnd,
    excludePages: excluded,
  });
  const controlWindow = controlTotalsForRange({
    store: ctx.store,
    instanceId: ctx.instanceId,
    startDate: windowStart,
    endDate: windowEnd,
    excludePages: excluded,
  });

  const pageBaseline = pagePeriodTotals({
    store: ctx.store,
    instanceId: ctx.instanceId,
    page: baseline.page,
    start: baselineStart,
    end: baselineEnd,
    queryFilter: baseline.trackedQueryStrings,
  });
  const pageWindow = pagePeriodTotals({
    store: ctx.store,
    instanceId: ctx.instanceId,
    page: baseline.page,
    start: windowStart,
    end: windowEnd,
    queryFilter: baseline.trackedQueryStrings,
  });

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

  const seriesRows = ctx.store.find(SEO_RANKINGS_COLLECTION, {
    instanceId: ctx.instanceId,
    filters: [
      { path: 'page', op: 'eq', value: baseline.page },
      { path: 'date', op: 'gte', value: baselineStart },
      { path: 'date', op: 'lte', value: windowEnd },
    ],
    limit: 5000,
  });
  const dailySeries = dailySeriesFromRows(
    seriesRows as Array<{
      date?: unknown;
      clicks?: unknown;
      impressions?: unknown;
      position?: unknown;
    }>,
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