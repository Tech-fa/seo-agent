import type { PageFactsRow } from '../onpage/types';
import { pageRankKey } from '../onpage/evidence';
import { clusterMainTerms } from './clusters';

export function pageCoversMainTerms(params: {
  pagePath: string;
  mainTerms: string[];
  pageFacts?: Pick<PageFactsRow, 'title' | 'headings' | 'h1s' | 'finalUrl'> | null;
}): boolean {
  if (!params.pageFacts || params.mainTerms.length === 0) {
    return false;
  }
  const factPath = pageRankKey(params.pageFacts.finalUrl ?? params.pagePath);
  const targetPath = pageRankKey(params.pagePath);
  if (factPath !== targetPath) {
    return false;
  }
  const title = (params.pageFacts.title ?? '').toLowerCase();
  const headingText = [
    ...(params.pageFacts.h1s ?? []),
    ...(params.pageFacts.headings ?? []),
  ]
    .join(' ')
    .toLowerCase();
  return params.mainTerms.every(
    (term) => title.includes(term) && headingText.includes(term),
  );
}

export function pageWellCoversCluster(params: {
  bestPage: string;
  bestPosition: number;
  queries: string[];
  pageFacts?: Pick<PageFactsRow, 'title' | 'headings' | 'h1s' | 'finalUrl'> | null;
}): boolean {
  if (params.bestPosition > 10) {
    return false;
  }
  const mainTerms = clusterMainTerms(params.queries);
  return pageCoversMainTerms({
    pagePath: params.bestPage,
    mainTerms,
    pageFacts: params.pageFacts,
  });
}