import type { IStoreService } from '../../../core/sdk';
import { type UnlinkedMentionInput, SEO_MENTIONS_COLLECTION } from './types';

export type MentionRefusalRule =
  | 'mention_missing_contact'
  | 'mention_already_linked'
  | 'mention_no_brand'
  | 'mention_google_scrape';

export type RecordMentionResult =
  | { ok: true; mentionId: string }
  | { ok: false; rule: MentionRefusalRule; message: string };

const GOOGLE_SERP_PATTERNS = [
  /google\.com\/search/i,
  /google\.[a-z.]+\/search/i,
];

export function isGoogleSearchUrl(url: string): boolean {
  return GOOGLE_SERP_PATTERNS.some((pattern) => pattern.test(url));
}

export function evaluateUnlinkedMention(
  input: UnlinkedMentionInput,
): RecordMentionResult {
  if (isGoogleSearchUrl(input.foundFromUrl) || isGoogleSearchUrl(input.pageUrl)) {
    return {
      ok: false,
      rule: 'mention_google_scrape',
      message: 'Mentions must not be found by scraping Google results',
    };
  }
  if (!input.brandMentioned) {
    return {
      ok: false,
      rule: 'mention_no_brand',
      message: 'The page must name the brand in text',
    };
  }
  if (input.hasLinkToSite) {
    return {
      ok: false,
      rule: 'mention_already_linked',
      message: 'The page already links to the site',
    };
  }
  const hasContact =
    (input.contactEmail?.trim().length ?? 0) > 3 ||
    (input.contactUrl?.trim().length ?? 0) > 3;
  if (!hasContact) {
    return {
      ok: false,
      rule: 'mention_missing_contact',
      message: 'A contact email or contact URL is required',
    };
  }
  return { ok: true, mentionId: '' };
}

export function recordUnlinkedMention(input: {
  store: IStoreService;
  instanceId: string;
  workspaceId: string;
  mention: UnlinkedMentionInput;
}): RecordMentionResult {
  const verdict = evaluateUnlinkedMention(input.mention);
  if (!verdict.ok) {
    return verdict;
  }
  const doc = input.store.put(SEO_MENTIONS_COLLECTION, {
    instanceId: input.instanceId,
    workspaceId: input.workspaceId,
    pageUrl: input.mention.pageUrl,
    source: input.mention.source,
    brandMentioned: true,
    hasLinkToSite: false,
    contactEmail: input.mention.contactEmail ?? null,
    contactUrl: input.mention.contactUrl ?? null,
    foundFromUrl: input.mention.foundFromUrl,
    recordedAt: new Date().toISOString(),
  });
  return { ok: true, mentionId: String(doc.id) };
}