import type { PackGuardContext } from '../../../core/sdk';
import type { SeoDiscoveryProfile } from '../profile.types';
import { lastDays } from '../search-console/totals';

export function readSeoDiscoveryProfile(
  ctx: Pick<PackGuardContext, 'instanceProfile'>,
): SeoDiscoveryProfile | null {
  const raw = ctx.instanceProfile?.seoDiscovery?.value;
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  return raw as SeoDiscoveryProfile;
}

export function impressionsLast90Days(
  ctx: Pick<PackGuardContext, 'guardSupplement'>,
  pagePath: string,
): number {
  const { rankingsOfPage } = (ctx.guardSupplement ?? {}) as {
    rankingsOfPage?: (page: string, since: string) => { impressions?: unknown }[];
  };
  const rows = rankingsOfPage?.(pagePath, lastDays(90).start) ?? [];
  return rows.reduce((total, row) => total + Number(row.impressions ?? 0), 0);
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