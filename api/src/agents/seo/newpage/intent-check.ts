import type { PageFactsRow } from '../onpage/types';
import { pageRankKey } from '../onpage/evidence';
import { pageWellCoversCluster } from './coverage';
import type { IntentCheckResult, NewPageCluster } from './types';

export function intentCheck(params: {
  cluster: Pick<NewPageCluster, 'queries' | 'bestPage' | 'bestPosition'>;
  pageFacts: PageFactsRow[];
}): IntentCheckResult {
  const facts = params.pageFacts.find(
    (row) => pageRankKey(row.finalUrl) === pageRankKey(params.cluster.bestPage),
  );
  const wellCovered = pageWellCoversCluster({
    bestPage: params.cluster.bestPage,
    bestPosition: params.cluster.bestPosition,
    queries: params.cluster.queries,
    pageFacts: facts,
  });
  if (wellCovered) {
    return {
      allowed: false,
      coveringPage: params.cluster.bestPage,
      detail: 'An existing page already covers this cluster.',
    };
  }
  return { allowed: true };
}