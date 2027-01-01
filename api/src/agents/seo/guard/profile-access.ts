import type { PackGuardContext, PackSummaryContext } from '../../../core/sdk';
import { isSameDomain } from '../crawl/wrong-domain';
import { comparablePath } from '../newpage/parse-content';
import type { SeoDiscoveryProfile } from '../profile.types';
import { hostFromDomainValue } from '../search-console/property-match';
import { findPageRows, lastDays, totalsSource } from '../search-console/totals';

export function readSeoDiscoveryProfile(
  ctx: Pick<PackGuardContext, 'instanceProfile'>,
): SeoDiscoveryProfile | null {
  const raw = ctx.instanceProfile?.seoDiscovery?.value;
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  return raw as SeoDiscoveryProfile;
}

/** The paths, as `comparablePath` gives them, of the site's pages that Google showed in the last 90 days. */
export function pathsWithImpressionsLast90Days(
  ctx: Pick<PackGuardContext, 'guardSupplement'>,
  profile: SeoDiscoveryProfile,
): Set<string> {
  const searchData = ctx.guardSupplement?.searchData as
    | Pick<PackSummaryContext, 'store' | 'instanceId'>
    | undefined;
  if (!searchData) {
    return new Set();
  }
  const { store, instanceId } = searchData;
  const site = new URL(`https://${hostFromDomainValue(profile.domain.value)}`);
  const range = lastDays(90);
  const rows = findPageRows(store, instanceId, range, totalsSource(store, instanceId, range.start));
  const shown = new Set(
    rows.filter(({ impressions }) => Number(impressions) > 0).map(({ page }) => String(page)),
  );
  return new Set(
    [...shown]
      .filter((page) => URL.canParse(page) && isSameDomain(site, new URL(page)))
      .map(comparablePath),
  );
}

export function collectAllowedSourcePaths(profile: SeoDiscoveryProfile): Set<string> {
  const allowed = new Set<string>();
  for (const path of [
    ...profile.sources.titles,
    ...profile.sources.meta,
    ...profile.sources.canonical,
    ...profile.sources.jsonld,
    ...profile.sources.links,
    ...profile.sources.sitemap,
  ]) {
    allowed.add(normalizeRepoPath(path));
  }
  for (const page of profile.pages) {
    for (const file of page.sourceFiles) {
      allowed.add(normalizeRepoPath(file));
    }
    if (page.template) {
      allowed.add(normalizeRepoPath(page.template));
    }
  }
  return allowed;
}

function normalizeRepoPath(path: string): string {
  return path.replace(/^\.\//, '').replace(/\\/g, '/');
}

export function touchedPathsFromEntries(
  entries: PackGuardContext['entries'],
): string[] {
  if (!entries?.length) {
    return [];
  }
  const paths: string[] = [];
  for (const entry of entries) {
    paths.push(entry.path);
    if (entry.previousPath) {
      paths.push(entry.previousPath);
    }
  }
  return paths;
}