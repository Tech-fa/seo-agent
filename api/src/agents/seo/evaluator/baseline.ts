import type { IStoreService, PackChangeSnapshot } from '../../../core/sdk';
import { normalizeComparableUrl } from '../index-coverage/url-normalize';
import { addDays, formatIsoDate, parseIsoDate } from '../search-console/dates';
import { findPageRows, findQueryRows, totalsSource } from '../search-console/totals';
import { aggregateByQuery, aggregateRankingsRows, toQueryMetrics } from './metrics';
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
  const rows = findQueryRows(params.store, params.instanceId, { start, end }, { page: params.page });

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

  const source = totalsSource(params.store, params.instanceId, start);
  const total =
    source === 'totals'
      ? aggregateRankingsRows(
          findPageRows(params.store, params.instanceId, { start, end }, source, params.page),
        )
      : aggregateRankingsRows(queries);

  return {
    page: params.page,
    kind: params.kind,
    commitAt: params.commitAt,
    baselineStart: start,
    baselineEnd: end,
    queries,
    total,
    source,
    trackedQueryStrings: queries.map((q) => q.query),
  };
}

/** The pages among the targets of a change, written the way Google's rows write them. */
export function pageUrlsFromTargets(targets: string[]): string[] {
  return targets
    .filter((target) => target.startsWith('http'))
    .map((target) => normalizeComparableUrl(target) ?? target);
}

export function pageUrlFromChange(change: PackChangeSnapshot): string {
  const [page] = pageUrlsFromTargets(change.targets);
  if (page) {
    return page;
  }
  throw new Error('SEO rank evaluator requires an http(s) target URL');
}