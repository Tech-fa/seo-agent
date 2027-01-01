import type { IStoreService } from '../../../core/sdk';
import { findQueryRows } from '../search-console/totals';
import { aggregateByQuery } from './metrics';

/** Best other page for a query in baseline by impressions. */
export function topCompetingPage(params: {
  store: IStoreService;
  instanceId: string;
  query: string;
  excludePage: string;
  start: string;
  end: string;
}): string | null {
  const rows = findQueryRows(
    params.store,
    params.instanceId,
    { start: params.start, end: params.end },
    { query: params.query },
  );
  const impressionsByPage = new Map<string, number>();
  for (const row of rows) {
    const page = String(row.page ?? '');
    if (!page || page === params.excludePage) {
      continue;
    }
    impressionsByPage.set(
      page,
      (impressionsByPage.get(page) ?? 0) + Number(row.impressions ?? 0),
    );
  }
  let best: string | null = null;
  let bestImp = 0;
  for (const [page, imp] of impressionsByPage) {
    if (imp > bestImp) {
      best = page;
      bestImp = imp;
    }
  }
  return best;
}

export function clicksForPageQuery(params: {
  store: IStoreService;
  instanceId: string;
  page: string;
  query: string;
  start: string;
  end: string;
}): number {
  const rows = findQueryRows(
    params.store,
    params.instanceId,
    { start: params.start, end: params.end },
    { page: params.page, query: params.query },
  );
  const byQuery = aggregateByQuery(
    rows as Array<{
      query?: unknown;
      clicks?: unknown;
      impressions?: unknown;
      position?: unknown;
    }>,
  );
  return byQuery.get(params.query)?.clicks ?? 0;
}