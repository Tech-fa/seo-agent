import { posix } from 'node:path';
import type { PackGuardContext, PackSummaryContext } from '../../../core/sdk';
import { isSameDomain } from '../crawl/wrong-domain';
import { hasPageFileName } from '../newpage/page-files';
import { comparablePath } from '../newpage/parse-content';
import {
  isNewPageChangeKind,
  newPageSourcePath,
  targetPagePath,
} from '../newpage/quality-gate';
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

function collectAllowedSourcePaths(profile: SeoDiscoveryProfile): Set<string> {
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

/** Changed files that discovery did not list. */
export function pathsOutsideSources(
  ctx: Pick<PackGuardContext, 'entries'>,
  profile: SeoDiscoveryProfile,
): string[] {
  const allowed = collectAllowedSourcePaths(profile);
  return touchedPathsFromEntries(ctx.entries)
    .map(normalizeRepoPath)
    .filter((path) => !allowed.has(path));
}

/**
 * Discovery lists only files that exist, so it cannot list the page that a
 * `newPage` change adds. One page file may be new, next to a known page and of
 * the same type. It must be the file that the quality gate checks, and that gate
 * checks one page per change.
 */
export function isOnlyTheNewPage(
  ctx: PackGuardContext,
  profile: SeoDiscoveryProfile,
  outside: string[],
): boolean {
  if (outside.length !== 1 || !isNewPageChangeKind(ctx.changeKind)) {
    return false;
  }
  // Files the agent only names as a target are listed as added too.
  const unchanged = (ctx.guardSupplement?.unchangedPaths ?? []) as string[];
  const addedPages = (ctx.entries ?? [])
    .filter((entry) => entry.change === 'added' && !unchanged.includes(entry.path))
    .map((entry) => normalizeRepoPath(entry.path))
    .filter(hasPageFileName);
  const [file] = addedPages;
  // Null when an approved draft is applied: its targets were checked in the pass.
  const target = targetPagePath(ctx);
  return (
    file !== undefined &&
    addedPages.length === 1 &&
    file === outside[0] &&
    (target === null || newPageSourcePath(ctx, profile, target) === file) &&
    profile.pages.some((page) =>
      page.sourceFiles.some((source) => isSibling(normalizeRepoPath(source), file)),
    )
  );
}

function isSibling(known: string, file: string): boolean {
  return (
    posix.dirname(known) === posix.dirname(file) &&
    posix.extname(known) === posix.extname(file)
  );
}

function normalizeRepoPath(path: string): string {
  return path.replace(/^\.\//, '').replace(/\\/g, '/');
}

function touchedPathsFromEntries(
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