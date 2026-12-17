import type { IStoreService, PackChangeSnapshot } from '../../../core/sdk';
import { addDays, formatIsoDate, parseIsoDate } from '../search-console/dates';
import { SEO_RANKINGS_COLLECTION } from '../search-console/types';
import { aggregateByQuery, toQueryMetrics } from './metrics';
import {
  BASELINE_DAYS,
  MIN_QUERY_IMPRESSIONS,
  type SeoChangeKind,
  type SeoRankBaseline,
} from './types';

export function baselineDateRange(commitAtIso: string): {
  start: string;
  end: string;
} {
  const commitDay = parseIsoDate(commitAtIso.slice(0, 10));
  const end = addDays(commitDay, -1);
  const start = addDays(commitDay, -BASELINE_DAYS);
  return { start: formatIsoDate(start), end: formatIsoDate(end) };
}

export function computeBaseline(params: {
  store: IStoreService;
  instanceId: string;
  page: string;
  kind: SeoChangeKind;
  commitAt: string;
}): SeoRankBaseline {
  const { start, end } = baselineDateRange(params.commitAt);
  const rows = params.store.find(SEO_RANKINGS_COLLECTION, {
    instanceId: params.instanceId,
    filters: [
      { path: 'page', op: 'eq', value: params.page },
      { path: 'date', op: 'gte', value: start },
      { path: 'date', op: 'lte', value: end },
    ],
    limit: 5000,
  });

  const byQuery = aggregateByQuery(
    rows as Array<{
      query?: unknown;
      clicks?: unknown;
      impressions?: unknown;
      position?: unknown;
    }>,
  );
  const queries = [...byQuery.entries()]
    .filter(([, totals]) => totals.impressions >= MIN_QUERY_IMPRESSIONS)
    .map(([query, totals]) => toQueryMetrics(query, totals))
    .sort((a, b) => b.impressions - a.impressions);

  let totalClicks = 0;
  let totalImpressions = 0;
  let positionSum = 0;
  for (const q of queries) {
    totalClicks += q.clicks;
    totalImpressions += q.impressions;
    positionSum += q.position * q.impressions;
  }
  const totalPosition =
    totalImpressions > 0 ? positionSum / totalImpressions : 0;

  return {
    page: params.page,
    kind: params.kind,
    commitAt: params.commitAt,
    baselineStart: start,
    baselineEnd: end,
    queries,
    total: {
      clicks: totalClicks,
      impressions: totalImpressions,
      position: totalPosition,
    },
    trackedQueryStrings: queries.map((q) => q.query),
  };
}

export function pageUrlFromChange(change: PackChangeSnapshot): string {
  const target = change.targets.find((t) => t.startsWith('http'));
  if (target) {
    return target;
  }
  throw new Error('SEO rank evaluator requires an http(s) target URL');
}