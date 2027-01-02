import type { PackSeedTask } from '../../core/sdk';
import {
  SEO_DISCOVERY_TASK_SLUG,
  SEO_SECTION_3_TASK_SLUGS,
} from './seed-catalog';

const BASE_TOOLS = ['profile.read', 'run.report'] as const;

/**
 * Added to every seed version. Bumped to 1 when tool names were stored wrongly
 * ("seo.seo.crawl_run", "seo.git.propose"): a stored task only takes a new seed
 * when its seedVersion goes up, so the bump rewrites those tasks on next start.
 */
const SEED_VERSION_BUMP = 1;

function task(
  slug: string,
  name: string,
  group: string,
  instructions: string,
  allowedTools: string[] = [...BASE_TOOLS],
  limits?: PackSeedTask['limits'],
): PackSeedTask {
  return {
    slug,
    name,
    group,
    instructions,
    doneLooksLike: 'Task outcome recorded on the run.',
    allowedTools,
    limits,
    seedVersion: 1 + SEED_VERSION_BUMP,
  };
}

function taskWithMeta(
  slug: (typeof SEO_SECTION_3_TASK_SLUGS)[number],
): PackSeedTask {
  const meta = SECTION_3_META[slug];
  return {
    slug,
    name: meta.name,
    group: meta.group,
    instructions: meta.instructions,
    doneLooksLike: 'Task outcome recorded on the run.',
    allowedTools: meta.tools ?? [...BASE_TOOLS],
    limits: meta.limits,
    seedVersion: taskSeedVersion(meta),
  };
}

function taskSeedVersion(meta: { seedVersion?: number }): number {
  return (meta.seedVersion ?? 1) + SEED_VERSION_BUMP;
}

const SECTION_3_META: Record<
  (typeof SEO_SECTION_3_TASK_SLUGS)[number],
  {
    name: string;
    group: string;
    instructions: string;
    tools?: string[];
    limits?: PackSeedTask['limits'];
    seedVersion?: number;
  }
> = {
  'crawl_site': {
    name: 'Crawl the site',
    group: 'technical',
    instructions:
      'Run a full technical crawl of the production domain and store page facts. Report every entry of domainProblems to the owner. seo.findings_list with the category wrong-domain or www-redirect gives the places, and in next who has to correct them. Do not edit anything in this task.',
    tools: ['seo.crawl_run', 'seo.findings_list'],
    seedVersion: 2,
  },
  'flag_duplicate_missing_tags': {
    name: 'Flag duplicate and missing tags',
    group: 'technical',
    instructions:
      'From the latest crawl, open findings for duplicate or missing titles and descriptions.',
    tools: ['seo.findings_list'],
  },
  'find_broken_internal_links': {
    name: 'Find broken internal links',
    group: 'technical',
    instructions: 'List broken internal links from the crawl with evidence.',
    tools: ['seo.findings_list'],
  },
  'validate_schema': {
    name: 'Validate structured data',
    group: 'technical',
    instructions:
      'Call seo.findings_list with state open once for each category: invalid-jsonld, recommended-business-details, business-details-mismatch, google-business-profile-link and self-serving-reviews. Recommended means optional: say so when you report it. For every detail the site does not show, and for every difference, ask the owner in one message: run.report with needsYou true and the questions in waitingDetail. Never guess an address, phone number, opening hours, service area or profile link.',
    tools: ['seo.findings_list'],
    seedVersion: 2,
  },
  'check_page_experience': {
    name: 'Check page experience',
    group: 'technical',
    instructions:
      'Review mobile rendering and Core Web Vitals findings for important URLs.',
    tools: ['seo.psi_run', 'seo.findings_list', 'seo.analytics_query'],
  },
  'diff_last_crawl': {
    name: 'Diff against last crawl',
    group: 'technical',
    instructions: 'Compare the latest crawl to the previous crawl.',
    tools: ['seo.crawl_diff'],
  },
  'compare_sitemap_index': {
    name: 'Compare sitemap and index',
    group: 'index',
    instructions: 'Build the index coverage report from sitemap and inspections.',
    tools: ['seo.index_report'],
  },
  'decide_indexing_url': {
    name: 'Decide indexing for a URL',
    group: 'index',
    instructions: 'Record an index or exclude decision for a URL.',
    tools: ['seo.index_decide'],
  },
  'submit_stale_sitemap': {
    name: 'Submit a stale sitemap',
    group: 'index',
    instructions: 'Submit an updated sitemap when it changed or has errors.',
    tools: ['seo.sitemaps_submit'],
  },
  'request_confirm_indexing': {
    name: 'Request and confirm indexing',
    group: 'index',
    instructions:
      'Request indexing in Search Console with seo.index_request for an eligible URL, then confirm the result with seo.index_inspect. When the request is refused, report the reason.',
    tools: ['browser.open', 'seo.index_inspect', 'seo.index_request'],
    limits: { budgetKey: 'indexRequest', actionType: 'requestIndexing' },
    seedVersion: 2,
  },
  'review_important_url': {
    name: 'Review an important URL',
    group: 'on-page',
    instructions:
      'Call seo.onpage_important_urls, pick one URL, then seo.onpage_review(url). Record gaps but do not edit yet unless a later task applies. When key events read "not measured", call seo.lead_tracking_report and pass its message and howToFix on to the owner; do not judge a page by its key events and never add tracking code.',
    tools: [
      'seo.onpage_important_urls',
      'seo.onpage_review',
      'seo.lead_tracking_report',
    ],
    seedVersion: 3,
  },
  'review_declining_page': {
    name: 'Review a declining page',
    group: 'on-page',
    instructions:
      'Call seo.rankings_declines twice: as it is, and with compareWith last_year, which finds slow losses. If site shows that the whole site lost clicks, record that first. Pick one declining page that you did not review recently; skip shows the next ones. If there is none, record that and stop. lastYear shows the clicks of the same weeks a year ago: a similar drop then means a season. Without it, say that the season is unknown. When the page has no impressions now, call seo.index_inspect: it may be removed, redirected or not indexed, so do not judge its content. Otherwise review it: seo.onpage_review for its content, seo.onpage_ctr_gap when clicks fell but position did not, seo.onpage_link_candidates when position fell. Record the page, the numbers, the periods, the queries behind the drop and what you would improve. Do not edit in this task.',
    tools: [
      'seo.rankings_declines',
      'seo.index_inspect',
      'seo.onpage_review',
      'seo.onpage_ctr_gap',
      'seo.onpage_link_candidates',
    ],
    limits: { cooldownHours: 72, requiresData: ['rankings'] },
  },
  'rewrite_title_meta': {
    name: 'Rewrite weak title or meta',
    group: 'on-page',
    instructions:
      'Call seo.onpage_ctr_gap for the URL. Rewrite title or meta only when weakTitleOrMeta is true; keep main query terms. Edit source files from the profile inventory, then git.propose with kind page, changeKind targets as the URL, and action pageChange.',
    tools: ['seo.onpage_ctr_gap', 'git.propose'],
    limits: { budgetKey: 'pageChange', actionType: 'pageChange' },
    seedVersion: 2,
  },
  'add_missing_schema': {
    name: 'Add missing schema',
    group: 'on-page',
    instructions:
      'Review the URL with seo.onpage_review. Add JSON-LD that matches visible content and passes crawl validation. For a local business use the most specific schema.org type, and add a property from a recommended-business-details finding (seo.findings_list with that category) only with the value in its siteShows, or one the owner gave you. When there is none, ask the owner: run.report with needsYou true and the question in waitingDetail. Never invent an address, phone number, opening hours or service area, and never mark up reviews of the business itself. Edit profile source files, then git.propose kind page with the URL as target.',
    tools: ['seo.onpage_review', 'seo.findings_list', 'git.propose'],
    limits: { budgetKey: 'pageChange', actionType: 'pageChange' },
    seedVersion: 3,
  },
  'add_internal_links': {
    name: 'Add internal links',
    group: 'on-page',
    instructions:
      'Use seo.onpage_link_candidates for the target URL. Add up to three internal links with descriptive, varied anchors from the returned sources, or fix a broken internal link to the correct live URL. git.propose kind page with targets listing each changed URL.',
    tools: ['seo.onpage_link_candidates', 'git.propose'],
    limits: { budgetKey: 'pageChange', actionType: 'pageChange' },
    seedVersion: 2,
  },
  'resolve_cannibalization': {
    name: 'Resolve cannibalization',
    group: 'on-page',
    instructions:
      'Run seo.onpage_cannibalization, pick one pair, keep keepUrl and differentiate differentiateUrl using titles, headings and links only (never change URLs; redirect is a recommendation). git.propose kind page targeting both URLs.',
    tools: ['seo.onpage_cannibalization', 'git.propose'],
    limits: { budgetKey: 'pageChange', actionType: 'pageChange' },
    seedVersion: 2,
  },
  'review_search_data': {
    name: 'Review the search data',
    group: 'on-page',
    instructions:
      'Call seo.search_close_to_top and pick the queries whose page needs little work, then seo.search_devices and note the pages in weakOnMobile. Tell the owner how non-brand clicks changed (seo.search_brand_split), whether the clicks come from the countries the business serves (seo.search_countries), which rich features show (seo.search_appearance), what image search brings (seo.search_images), and where Google chose another canonical (seo.search_canonicals). Every answer has its own dataThrough: give it with the figures. When an answer says there is too little data or none, say that and draw no conclusion. Change nothing in this task.',
    tools: [
      'seo.search_close_to_top',
      'seo.search_devices',
      'seo.search_brand_split',
      'seo.search_countries',
      'seo.search_appearance',
      'seo.search_images',
      'seo.search_canonicals',
    ],
  },
  'find_gap_cluster': {
    name: 'Find a gap cluster',
    group: 'new-pages',
    instructions:
      'Call seo.newpage_gaps and pick one cluster with evidence (impressions and queries from the tool only).',
    tools: ['seo.newpage_gaps', 'seo.newpage_intent_check'],
    seedVersion: 2,
  },
  'write_new_page': {
    name: 'Write a new page',
    group: 'new-pages',
    instructions: [
      'Pick one gap cluster from seo.newpage_gaps and run seo.newpage_intent_check.',
      'Before writing anything, call seo.newpage_proof with the queries and bestPage of the cluster. It lists the projects, photos, testimonials, prices, FAQs and facts that really exist for the topic.',
      'When it says ask_owner, do not write the page. Call seo.newpage_ask_owner with specific questions about what is missing, or pick another cluster and collect its own proof. When bestPage already covers part of the topic and there is too little for a separate page, recommend improving that page in your run.report summary.',
      'When it says write, author one page following the profile conventions with unique title, meta description, H1, at least 300 words of body copy, at least two internal links in to the new URL, and a sitemap entry.',
      'Make each main section answer one question a customer would ask: put the question in the heading and the direct answer in the first sentence or two, then the detail.',
      'Never invent testimonials, reviews, projects, statistics, qualifications or locations. Use only what the proof says, quote customers word for word (read a text that ends in … in full first, by its id), and leave out what you cannot back up.',
      'Then git.propose with kind newPage, action budget newPage, targets listing the new page URL, and claims listing every factual statement: text copied exactly from the page, and source set to the proof id behind it. Leave source out when nothing backs the statement, so the owner sees it.',
    ].join('\n'),
    tools: [
      'seo.newpage_gaps',
      'seo.newpage_intent_check',
      'seo.newpage_proof',
      'seo.newpage_ask_owner',
      'git.propose',
    ],
    limits: { budgetKey: 'newPage', actionType: 'newPage' },
    seedVersion: 3,
  },
  'snapshot_links_diff': {
    name: 'Snapshot links and diff',
    group: 'authority',
    instructions:
      'Call seo.links_snapshot (Search Console export via Chrome) then seo.links_diff for new and lost referring domains.',
    tools: ['seo.links_snapshot', 'seo.links_diff'],
    seedVersion: 2,
  },
  'find_qualifying_directory': {
    name: 'Find a qualifying directory',
    group: 'authority',
    instructions:
      'Read the directory site, then seo.directory_qualify with relevance and editorial-review evidence.',
    tools: ['seo.directory_qualify', 'seo.directory_submit_draft'],
    seedVersion: 2,
  },
  'find_unlinked_mentions': {
    name: 'Find unlinked mentions',
    group: 'authority',
    instructions:
      'From referring domains, press or partner pages (never Google results), record mentions with seo.mentions_find.',
    tools: ['seo.mentions_find'],
    seedVersion: 2,
  },
  'draft_outreach': {
    name: 'Draft outreach',
    group: 'authority',
    instructions:
      'Draft a first outreach email with seo.outreach_draft (includes opt-out line; approval queue).',
    tools: ['seo.outreach_draft'],
    limits: { budgetKey: 'outreach', actionType: 'outreach' },
    seedVersion: 2,
  },
  'follow_up_outreach': {
    name: 'Follow up outreach once',
    group: 'authority',
    instructions:
      'After seven days with no reply, one follow-up via seo.outreach_draft with contactKind follow_up.',
    tools: ['seo.outreach_draft'],
    limits: { budgetKey: 'outreach', actionType: 'outreach' },
    seedVersion: 2,
  },
  'recheck_observed_changes': {
    name: 'Recheck changes under observation',
    group: 'measurement',
    instructions: 'Review changes in observation and their latest verdicts.',
    tools: ['changes.list'],
  },
  'write_before_after': {
    name: 'Write before-and-after',
    group: 'measurement',
    instructions: 'Summarize before-and-after metrics for a completed change.',
    tools: ['store.read'],
  },
  'rediscover_site': {
    name: 'Rediscover the site',
    group: 'housekeeping',
    instructions:
      'Re-run discovery when the repo changed materially since the last profile.',
    tools: ['profile.write', 'store.read'],
  },
  'answer_messages': {
    name: 'Answer your messages',
    group: 'housekeeping',
    instructions: 'Read queued messages and respond helpfully.',
    tools: ['store.read'],
  },
};

export const seoSeedTasks: PackSeedTask[] = [
  task(
    SEO_DISCOVERY_TASK_SLUG,
    'Discover the site',
    'discovery',
    'Map the production domain, framework, rendering, sources, build command and page inventory. Write the profile with evidence.',
    ['profile.write', 'store.read', 'browser.open'],
  ),
  ...SEO_SECTION_3_TASK_SLUGS.map((slug) => taskWithMeta(slug)),
];