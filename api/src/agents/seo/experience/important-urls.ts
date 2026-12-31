import type { IStoreService } from '../../../core/sdk';
import { hostFromDomainValue } from '../search-console/property-match';
import { normalizePageUrl } from './path-normalize';
import { findPageRows, lastDays, totalsSource } from '../search-console/totals';

const TOP_BY_IMPRESSIONS = 20;
const WINDOW_DAYS = 90;

export function selectImportantUrls(
  store: IStoreService,
  instanceId: string,
  domainValue: string,
  now = new Date(),
): string[] {
  const host = hostFromDomainValue(domainValue);
  const home = normalizePageUrl(`https://${host}/`);

  const range = lastDays(WINDOW_DAYS, now);
  const source = totalsSource(store, instanceId, range.start);
  const rows = findPageRows(store, instanceId, range, source);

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