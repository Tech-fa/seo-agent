import type { PageFactsRow } from '../onpage/types';
import { pageRankKey } from '../onpage/evidence';
import {
  buildQueryClusters,
  clusterId,
  clusterMainTerms,
  impressionsMeetThreshold,
} from './clusters';
import { pageCoversMainTerms } from './coverage';
import type { GapCluster, RankingInputRow } from './types';

export function findGapClusters(params: {
  rankings: RankingInputRow[];
  pageFacts: PageFactsRow[];
  now?: Date;
}): GapCluster[] {
  const factsByPath = new Map<string, PageFactsRow>();
  for (const row of params.pageFacts) {
    factsByPath.set(pageRankKey(row.finalUrl), row);
  }

  const gaps: GapCluster[] = [];
  for (const cluster of buildQueryClusters(params.rankings, params.now)) {
    if (!impressionsMeetThreshold(cluster.impressions)) {
      continue;
    }
    const mainTerms = clusterMainTerms(cluster.queries);
    const facts = factsByPath.get(pageRankKey(cluster.bestPage));
    const covers = pageCoversMainTerms({
      pagePath: cluster.bestPage,
      mainTerms,
      pageFacts: facts,
    });
    const weakPosition = cluster.bestPosition > 10;
    const missingCoverage = !covers;
    if (!weakPosition && !missingCoverage) {
      continue;
    }
    gaps.push({
      id: clusterId(cluster.queries),
      queries: cluster.queries,
      mainTerms,
      impressions: cluster.impressions,
      bestPage: cluster.bestPage,
      bestPosition: cluster.bestPosition,
      reason: weakPosition ? 'weak_position' : 'missing_coverage',
    });
  }
  return gaps.sort((a, b) => b.impressions - a.impressions);
}