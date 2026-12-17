import type { PackGuardContext } from '../../../core/sdk';
import type { SeoDiscoveryProfile, SeoRankingRow } from '../profile.types';

export function readSeoDiscoveryProfile(
  ctx: Pick<PackGuardContext, 'instanceProfile'>,
): SeoDiscoveryProfile | null {
  const raw = ctx.instanceProfile?.seoDiscovery?.value;
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  return raw as SeoDiscoveryProfile;
}

export function readSeoRankings(
  ctx: Pick<PackGuardContext, 'guardSupplement'>,
): SeoRankingRow[] {
  const rows = ctx.guardSupplement?.rankings;
  if (!Array.isArray(rows)) {
    return [];
  }
  const parsed: SeoRankingRow[] = [];
  for (const row of rows) {
    if (typeof row !== 'object' || row === null) {
      continue;
    }
    const body =
      'body' in row && typeof (row as { body?: unknown }).body === 'object'
        ? ((row as { body: Record<string, unknown> }).body as Record<
            string,
            unknown
          >)
        : (row as Record<string, unknown>);
    const page = body.page;
    const date = body.date;
    const impressions = body.impressions;
    if (
      typeof page !== 'string' ||
      typeof date !== 'string' ||
      typeof impressions !== 'number'
    ) {
      continue;
    }
    const entry: SeoRankingRow = { page, date, impressions };
    if (typeof body.clicks === 'number') {
      entry.clicks = body.clicks;
    }
    parsed.push(entry);
  }
  return parsed;
}

export function impressionsLast90Days(
  pagePath: string,
  rankings: SeoRankingRow[],
  now = new Date(),
): number {
  const cutoff = now.getTime() - 90 * 86_400_000;
  let total = 0;
  for (const row of rankings) {
    if (row.page !== pagePath) {
      continue;
    }
    if (Date.parse(row.date) >= cutoff) {
      total += row.impressions;
    }
  }
  return total;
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