import { inLastNDays } from '../onpage/evidence';
import type { RankingInputRow } from './types';
import { GAP_WINDOW_DAYS, MIN_CLUSTER_IMPRESSIONS } from './types';
import { mainTermsFromQueries, tokenizeQuery } from './tokens';

export interface QueryAggregate {
  query: string;
  impressions: number;
  pages: Map<string, { impressions: number; position: number }>;
}

function aggregateQueries(
  rows: RankingInputRow[],
  now: Date,
): QueryAggregate[] {
  const byQuery = new Map<string, QueryAggregate>();
  for (const row of rows) {
    if (!inLastNDays(row.date, now, GAP_WINDOW_DAYS)) {
      continue;
    }
    const agg =
      byQuery.get(row.query) ??
      ({
        query: row.query,
        impressions: 0,
        pages: new Map(),
      } satisfies QueryAggregate);
    agg.impressions += row.impressions;
    const pageRow = agg.pages.get(row.page) ?? {
      impressions: 0,
      position: 0,
    };
    const weight = pageRow.impressions + row.impressions;
    const weightedPos =
      pageRow.position * pageRow.impressions + row.position * row.impressions;
    pageRow.impressions += row.impressions;
    pageRow.position =
      pageRow.impressions > 0 ? weightedPos / pageRow.impressions : row.position;
    agg.pages.set(row.page, pageRow);
    byQuery.set(row.query, agg);
  }
  return [...byQuery.values()];
}

function queriesLinked(a: QueryAggregate, b: QueryAggregate): boolean {
  const tokensA = new Set(tokenizeQuery(a.query));
  const tokensB = new Set(tokenizeQuery(b.query));
  let sharedToken = false;
  for (const t of tokensA) {
    if (tokensB.has(t)) {
      sharedToken = true;
      break;
    }
  }
  if (!sharedToken) {
    return false;
  }
  for (const page of a.pages.keys()) {
    if (b.pages.has(page)) {
      return true;
    }
  }
  return false;
}

function clusterFromQueries(queries: QueryAggregate[]): {
  queries: string[];
  impressions: number;
  bestPage: string;
  bestPosition: number;
} {
  let impressions = 0;
  let bestPage = '';
  let bestPosition = 100;
  for (const q of queries) {
    impressions += q.impressions;
    for (const [page, stats] of q.pages) {
      if (
        stats.impressions > 0 &&
        (bestPage === '' || stats.position < bestPosition)
      ) {
        bestPage = page;
        bestPosition = stats.position;
      }
    }
  }
  return {
    queries: queries.map((q) => q.query),
    impressions,
    bestPage,
    bestPosition,
  };
}

export function buildQueryClusters(
  rows: RankingInputRow[],
  now = new Date(),
): ReturnType<typeof clusterFromQueries>[] {
  const aggregates = aggregateQueries(rows, now);
  if (aggregates.length === 0) {
    return [];
  }

  const parent = aggregates.map((_, i) => i);
  function find(i: number): number {
    if (parent[i] !== i) {
      parent[i] = find(parent[i]!);
    }
    return parent[i]!;
  }
  function union(a: number, b: number): void {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) {
      parent[rb] = ra;
    }
  }

  for (let i = 0; i < aggregates.length; i += 1) {
    for (let j = i + 1; j < aggregates.length; j += 1) {
      if (queriesLinked(aggregates[i]!, aggregates[j]!)) {
        union(i, j);
      }
    }
  }

  const groups = new Map<number, QueryAggregate[]>();
  for (let i = 0; i < aggregates.length; i += 1) {
    const root = find(i);
    const list = groups.get(root) ?? [];
    list.push(aggregates[i]!);
    groups.set(root, list);
  }

  return [...groups.values()].map((group) => clusterFromQueries(group));
}

export function clusterId(queries: string[]): string {
  return [...queries].sort().join('|').slice(0, 120);
}

export function impressionsMeetThreshold(impressions: number): boolean {
  return impressions >= MIN_CLUSTER_IMPRESSIONS;
}

export function clusterMainTerms(queries: string[]): string[] {
  return mainTermsFromQueries(queries);
}