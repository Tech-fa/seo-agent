import type { PackGuardContext } from '../../../core/sdk';
import type { SeoDiscoveryProfile } from '../profile.types';
import { pageRankKey } from '../onpage/evidence';
import {
  countInboundLinksToPath,
  loadExistingPageContents,
  parsePageContentFromFile,
  sitemapDiffListsPath,
  sitemapListsPath,
} from './parse-content';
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

function readProfile(ctx: PackGuardContext): SeoDiscoveryProfile | null {
  const raw = ctx.instanceProfile?.seoDiscovery?.value;
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  return raw as SeoDiscoveryProfile;
}

function targetPagePath(ctx: PackGuardContext): string | null {
  const targets = ctx.guardSupplement?.proposeTargets;
  if (Array.isArray(targets) && typeof targets[0] === 'string') {
    return pageRankKey(targets[0]);
  }
  const added = ctx.entries?.find((e) => e.change === 'added');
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
  const newPage =
    injected ??
    (() => {
      const entry = ctx.entries?.find((e) => e.change === 'added' || e.change === 'modified');
      if (!entry) {
        return null;
      }
      const inventory = profile.pages.find((p) => p.path === pagePath);
      const source =
        inventory?.sourceFiles[0] ??
        (entry.change === 'added' ? entry.path : undefined);
      if (!source) {
        return null;
      }
      return parsePageContentFromFile(ctx.workspacePath, source, pagePath);
    })();

  if (!newPage) {
    return false;
  }

  const sitemapIncludes =
    sitemapDiffListsPath(ctx.diff, pagePath) ||
    sitemapListsPath(ctx.workspacePath, profile, pagePath);

  const inbound =
    typeof ctx.guardSupplement?.inboundLinkCount === 'number'
      ? ctx.guardSupplement.inboundLinkCount
      : countInboundLinksToPath(ctx.workspacePath, profile, pagePath);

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