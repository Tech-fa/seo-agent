import type { PackGuardContext } from '../../../core/sdk';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SeoDiscoveryProfile } from '../profile.types';
import { pageRankKey } from '../onpage/evidence';
import {
  countInboundLinksToPath,
  loadExistingPageContents,
  parsePageContentFromFile,
  sitemapDiffListsPath,
  sitemapListsPath,
} from './parse-content';
import { isPageFile } from './page-files';
import { evaluateNewPageQuality, type QualityRefusalReason } from './quality';
import { SEO_NEWPAGE_QUALITY_RULE_ID, type NewPageDraftContent } from './types';

export { SEO_NEWPAGE_QUALITY_RULE_ID };

const NEW_PAGE_CHANGE_KINDS = new Set(['newPage', 'seo.newPage']);

export function isNewPageChangeKind(changeKind: string | undefined): boolean {
  if (!changeKind) {
    return false;
  }
  return NEW_PAGE_CHANGE_KINDS.has(changeKind);
}

export function readProfile(ctx: PackGuardContext): SeoDiscoveryProfile | null {
  const raw = ctx.instanceProfile?.seoDiscovery?.value;
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  return raw as SeoDiscoveryProfile;
}

export function targetPagePath(ctx: PackGuardContext): string | null {
  const targets = ctx.guardSupplement?.proposeTargets;
  const added = ctx.entries?.find((e) => e.change === 'added');
  if (Array.isArray(targets) && typeof targets[0] === 'string') {
    const paths = targets.map((target) => pageRankKey(String(target)));
    const pages = readProfile(ctx)?.pages ?? [];
    const existing = (path: string) =>
      pages.some(
        (page) =>
          page.path === path &&
          !ctx.entries?.some(
            (e) => e.change === 'added' && page.sourceFiles.includes(e.path),
          ),
      );
    // Links added to existing pages may be listed too; the new page is the one to check.
    return (added && paths.find((path) => !existing(path))) ?? paths[0]!;
  }
  if (added) {
    const profile = readProfile(ctx);
    const match = profile?.pages.find((p) =>
      p.sourceFiles.includes(added.path),
    );
    if (match) {
      return pageRankKey(match.path);
    }
  }
  return null;
}

function isPage(
  ctx: PackGuardContext,
  profile: SeoDiscoveryProfile,
  file: string,
): boolean {
  try {
    const source = readFileSync(join(ctx.workspacePath, file), 'utf8');
    return isPageFile(file, source, profile);
  } catch {
    return false;
  }
}

/** Workspace path of the file that holds the new page. */
export function newPageSourcePath(
  ctx: PackGuardContext,
  profile: SeoDiscoveryProfile,
  pagePath: string,
): string | null {
  const added = (ctx.entries ?? []).filter((e) => e.change === 'added');
  const entry =
    added.find((e) => isPage(ctx, profile, e.path)) ??
    added[0] ??
    ctx.entries?.find((e) => e.change === 'modified');
  if (!entry) {
    return null;
  }
  const inventory = profile.pages.find((p) => p.path === pagePath);
  return (
    inventory?.sourceFiles[0] ??
    (entry.change === 'added' ? entry.path : null)
  );
}

function draftFromSupplement(
  supplement: Record<string, unknown> | undefined,
): NewPageDraftContent | null {
  const raw = supplement?.newPageDraft;
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  return raw as NewPageDraftContent;
}

export function checkNewPageQualityGate(ctx: PackGuardContext): boolean {
  const changeKind = String(ctx.guardSupplement?.proposeChangeKind ?? '');
  if (!isNewPageChangeKind(changeKind)) {
    return true;
  }

  const profile = readProfile(ctx);
  const pagePath = targetPagePath(ctx);
  if (!profile || !pagePath) {
    return false;
  }

  const injected = draftFromSupplement(ctx.guardSupplement);
  const source = newPageSourcePath(ctx, profile, pagePath);
  const newPage =
    injected ??
    (source
      ? parsePageContentFromFile(ctx.workspacePath, source, pagePath)
      : null);

  if (!newPage) {
    return false;
  }

  const sitemapIncludes =
    sitemapDiffListsPath(ctx.diff, pagePath) ||
    sitemapListsPath(ctx.workspacePath, profile, pagePath);

  const inbound =
    typeof ctx.guardSupplement?.inboundLinkCount === 'number'
      ? ctx.guardSupplement.inboundLinkCount
      : countInboundLinksToPath(
          ctx.workspacePath,
          profile,
          pagePath,
          source ?? undefined,
        );

  const existing =
    (Array.isArray(ctx.guardSupplement?.existingPages)
      ? (ctx.guardSupplement.existingPages as NewPageDraftContent[])
      : null) ?? loadExistingPageContents(ctx.workspacePath, profile, [pagePath]);

  const result = evaluateNewPageQuality({
    draft: newPage,
    sitemapIncludesPage: sitemapIncludes,
    inboundLinkCount: inbound,
    existingPages: existing,
  });
  return result.ok;
}

export function qualityRefusalMessage(reason: QualityRefusalReason): string {
  switch (reason) {
    case 'word_count':
      return 'New page needs at least 300 words, title, meta description and H1.';
    case 'copied_paragraph':
      return 'New page reuses a paragraph from an existing page.';
    case 'inbound_links':
      return 'New page needs at least two internal links in.';
    case 'sitemap':
      return 'New page URL must be added to the sitemap.';
    case 'duplicate_title':
      return 'New page title must be unique.';
    case 'duplicate_h1':
      return 'New page H1 must be unique.';
    case 'template_similarity':
      return 'New page is too similar to an existing page (template swap).';
    default:
      return 'New page failed quality gate.';
  }
}