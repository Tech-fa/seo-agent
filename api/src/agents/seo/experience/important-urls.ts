import type { IStoreService } from '../../../core/sdk';
import { hostFromDomainValue } from '../search-console/property-match';
import { normalizePageUrl } from './path-normalize';
import { SEO_RANKINGS_COLLECTION } from '../search-console/types';

const TOP_BY_IMPRESSIONS = 20;

export function selectImportantUrls(
  store: IStoreService,
  instanceId: string,
  domainValue: string,
): string[] {
  const host = hostFromDomainValue(domainValue);
  const home = normalizePageUrl(`https://${host}/`);

  const rows = store.find(SEO_RANKINGS_COLLECTION, {
    instanceId,
    limit: 50_000,
  });

  const impressionsByPage = new Map<string, number>();
  for (const row of rows) {
    const page = row.page;
    if (typeof page !== 'string') {
      continue;
    }
    const impressions =
      typeof row.impressions === 'number' ? row.impressions : 0;
    impressionsByPage.set(
      normalizePageUrl(page),
      (impressionsByPage.get(normalizePageUrl(page)) ?? 0) + impressions,
    );
  }

  const topPages = [...impressionsByPage.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, TOP_BY_IMPRESSIONS)
    .map(([url]) => url);

  const urls = new Set<string>([home, ...topPages]);
  return [...urls];
}