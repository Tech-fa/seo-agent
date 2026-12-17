import { SITEMAP_ERROR_RESUBMIT_DAYS } from './types';

export interface SitemapStalenessInput {
  contentHash: string;
  lastSubmittedHash?: string | null;
  lastReadHasErrors?: boolean;
  lastReadAt?: string | null;
  now?: Date;
}

export function shouldSubmitSitemap(input: SitemapStalenessInput): boolean {
  const lastHash = input.lastSubmittedHash ?? null;
  if (!lastHash || lastHash !== input.contentHash) {
    return true;
  }
  if (!input.lastReadHasErrors) {
    return false;
  }
  if (!input.lastReadAt) {
    return true;
  }
  const now = input.now ?? new Date();
  const readAt = new Date(input.lastReadAt);
  const ageMs = now.getTime() - readAt.getTime();
  const ageDays = ageMs / 86_400_000;
  return ageDays >= SITEMAP_ERROR_RESUBMIT_DAYS;
}