/** Seed task slugs aligned with docs/agents/seo/seo-spec.md section 3. */
export const SEO_SECTION_3_TASK_SLUGS = [
  'crawl_site',
  'flag_duplicate_missing_tags',
  'find_broken_internal_links',
  'validate_schema',
  'check_page_experience',
  'diff_last_crawl',
  'compare_sitemap_index',
  'decide_indexing_url',
  'submit_stale_sitemap',
  'request_confirm_indexing',
  'review_important_url',
  'review_declining_page',
  'rewrite_title_meta',
  'add_missing_schema',
  'add_internal_links',
  'resolve_cannibalization',
  'review_search_data',
  'find_gap_cluster',
  'write_new_page',
  'snapshot_links_diff',
  'find_qualifying_directory',
  'find_unlinked_mentions',
  'draft_outreach',
  'follow_up_outreach',
  'recheck_observed_changes',
  'write_before_after',
  'rediscover_site',
  'answer_messages',
] as const;

export type SeoSection3TaskSlug = (typeof SEO_SECTION_3_TASK_SLUGS)[number];

export const SEO_DISCOVERY_TASK_SLUG = 'discover_site';