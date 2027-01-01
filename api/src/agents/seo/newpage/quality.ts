import {
  MAX_PAGE_SIMILARITY,
  MIN_BODY_WORDS,
  MIN_INBOUND_LINKS,
  type NewPageDraftContent,
  type NewPageQualityInput,
} from './types';
import { maxSimilarityToExisting } from './similarity';
import { normalizeParagraph } from './tokens';

export type QualityRefusalReason =
  | 'word_count'
  | 'copied_paragraph'
  | 'inbound_links'
  | 'sitemap'
  | 'duplicate_title'
  | 'duplicate_h1'
  | 'template_similarity';

/**
 * Many Markdown sites print the title as the H1, so their files have none. A new
 * page may do the same when most Markdown pages of the site are written that way.
 */
function titleIsHeading(existingPages: NewPageDraftContent[]): boolean {
  const titled = existingPages.filter((page) => page.format === 'markdown' && page.title);
  return titled.filter((page) => !page.h1).length > titled.length / 2;
}

export function evaluateNewPageQuality(
  input: NewPageQualityInput,
): { ok: true } | { ok: false; reason: QualityRefusalReason } {
  if (input.draft.bodyWordCount < MIN_BODY_WORDS) {
    return { ok: false, reason: 'word_count' };
  }
  const usesTitle = titleIsHeading(input.existingPages);
  const headingOf = (page: NewPageDraftContent): string =>
    page.h1 || (page.format === 'markdown' && usesTitle ? page.title : '');
  const h1 = headingOf(input.draft);
  const lacksHeading = input.draft.format !== undefined && !(input.draft.title && h1);
  if (!input.draft.metaDescription.trim() || lacksHeading) {
    return { ok: false, reason: 'word_count' };
  }
  if (!input.sitemapIncludesPage) {
    return { ok: false, reason: 'sitemap' };
  }
  if (input.inboundLinkCount < MIN_INBOUND_LINKS) {
    return { ok: false, reason: 'inbound_links' };
  }
  const draftParagraphs = new Set(input.draft.paragraphs.map(normalizeParagraph));
  for (const existing of input.existingPages) {
    for (const paragraph of existing.paragraphs) {
      const normalized = normalizeParagraph(paragraph);
      if (normalized.length > 40 && draftParagraphs.has(normalized)) {
        return { ok: false, reason: 'copied_paragraph' };
      }
    }
    if (existing.title && existing.title === input.draft.title) {
      return { ok: false, reason: 'duplicate_title' };
    }
    if (h1 && headingOf(existing) === h1) {
      return { ok: false, reason: 'duplicate_h1' };
    }
  }
  const similarity = maxSimilarityToExisting(
    input.draft.bodyText,
    input.existingPages.map((p) => p.bodyText),
  );
  if (similarity > MAX_PAGE_SIMILARITY) {
    return { ok: false, reason: 'template_similarity' };
  }
  return { ok: true };
}