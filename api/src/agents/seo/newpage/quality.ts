import {
  MAX_PAGE_SIMILARITY,
  MIN_BODY_WORDS,
  MIN_INBOUND_LINKS,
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

export function evaluateNewPageQuality(
  input: NewPageQualityInput,
): { ok: true } | { ok: false; reason: QualityRefusalReason } {
  if (input.draft.bodyWordCount < MIN_BODY_WORDS) {
    return { ok: false, reason: 'word_count' };
  }
  if (!input.draft.metaDescription.trim()) {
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
    if (existing.h1 && existing.h1 === input.draft.h1) {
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