/** Seed task slugs aligned with docs/agents/seo/seo-spec.md section 3. */
export const SEO_SECTION_3_TASK_SLUGS = [
  'crawl-site',
  'flag-duplicate-missing-tags',
  'find-broken-internal-links',
  'validate-schema',
  'check-page-experience',
  'diff-last-crawl',
  'compare-sitemap-index',
  'decide-indexing-url',
  'submit-stale-sitemap',
  'request-confirm-indexing',
  'review-important-url',
  'rewrite-title-meta',
  'add-missing-schema',
  'add-internal-links',
  'resolve-cannibalization',
  'find-gap-cluster',
  'write-new-page',
  'snapshot-links-diff',
  'find-qualifying-directory',
  'find-unlinked-mentions',
  'draft-outreach',
  'follow-up-outreach',
  'recheck-observed-changes',
  'write-before-after',
  'rediscover-site',
  'answer-messages',
] as const;

export type SeoSection3TaskSlug = (typeof SEO_SECTION_3_TASK_SLUGS)[number];

export const SEO_DISCOVERY_TASK_SLUG = 'discover-site';