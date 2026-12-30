import type { PackSeedTask } from '../../core/sdk';
import {
  SEO_DISCOVERY_TASK_SLUG,
  SEO_SECTION_3_TASK_SLUGS,
} from './seed-catalog';

const BASE_TOOLS = ['profile.read', 'run.report'] as const;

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
    seedVersion: 1,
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
  return meta.seedVersion ?? 1;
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
  'crawl-site': {
    name: 'Crawl the site',
    group: 'technical',
    instructions:
      'Run a full technical crawl of the production domain and store page facts.',
    tools: ['seo.crawl.run'],
  },
  'flag-duplicate-missing-tags': {
    name: 'Flag duplicate and missing tags',
    group: 'technical',
    instructions:
      'From the latest crawl, open findings for duplicate or missing titles and descriptions.',
    tools: ['seo.findings.list'],
  },
  'find-broken-internal-links': {
    name: 'Find broken internal links',
    group: 'technical',
    instructions: 'List broken internal links from the crawl with evidence.',
    tools: ['seo.findings.list'],
  },
  'validate-schema': {
    name: 'Validate structured data',
    group: 'technical',
    instructions:
      'Call seo.findings.list with state open once for each category: invalid-jsonld, recommended-business-details, business-details-mismatch, google-business-profile-link and self-serving-reviews. Recommended means optional: say so when you report it. For every detail the site does not show, and for every difference, ask the owner in one message: run.report with needsYou true and the questions in waitingDetail. Never guess an address, phone number, opening hours, service area or profile link.',
    tools: ['seo.findings.list'],
    seedVersion: 2,
  },
  'check-page-experience': {
    name: 'Check page experience',
    group: 'technical',
    instructions:
      'Review mobile rendering and Core Web Vitals findings for important URLs.',
    tools: ['seo.psi.run', 'seo.findings.list', 'seo.analytics.query'],
  },
  'diff-last-crawl': {
    name: 'Diff against last crawl',
    group: 'technical',
    instructions: 'Compare the latest crawl to the previous crawl.',
    tools: ['seo.crawl.diff'],
  },
  'compare-sitemap-index': {
    name: 'Compare sitemap and index',
    group: 'index',
    instructions: 'Build the index coverage report from sitemap and inspections.',
    tools: ['seo.index.report'],
  },
  'decide-indexing-url': {
    name: 'Decide indexing for a URL',
    group: 'index',
    instructions: 'Record an index or exclude decision for a URL.',
    tools: ['seo.index.decide'],
  },
  'submit-stale-sitemap': {
    name: 'Submit a stale sitemap',
    group: 'index',
    instructions: 'Submit an updated sitemap when it changed or has errors.',
    tools: ['seo.sitemaps.submit'],
  },
  'request-confirm-indexing': {
    name: 'Request and confirm indexing',
    group: 'index',
    instructions:
      'Request indexing in Search Console for an eligible URL and confirm the result.',
    tools: ['browser.open', 'seo.index.inspect'],
    limits: { budgetKey: 'indexRequest', actionType: 'requestIndexing' },
  },
  'review-important-url': {
    name: 'Review an important URL',
    group: 'on-page',
    instructions:
      'Call seo.onpage.importantUrls, pick one URL, then seo.onpage.review(url). Record gaps but do not edit yet unless a later task applies.',
    tools: ['seo.onpage.importantUrls', 'seo.onpage.review'],
    seedVersion: 2,
  },
  'rewrite-title-meta': {
    name: 'Rewrite weak title or meta',
    group: 'on-page',
    instructions:
      'Call seo.onpage.ctrGap for the URL. Rewrite title or meta only when weakTitleOrMeta is true; keep main query terms. Edit source files from the profile inventory, then git.propose with kind page, changeKind targets as the URL, and action pageChange.',
    tools: ['seo.onpage.ctrGap', 'git.propose'],
    limits: { budgetKey: 'pageChange', actionType: 'pageChange' },
    seedVersion: 2,
  },
  'add-missing-schema': {
    name: 'Add missing schema',
    group: 'on-page',
    instructions:
      'Review the URL with seo.onpage.review. Add JSON-LD that matches visible content and passes crawl validation. For a local business use the most specific schema.org type, and add a property from a recommended-business-details finding (seo.findings.list with that category) only with the value in its siteShows, or one the owner gave you. When there is none, ask the owner: run.report with needsYou true and the question in waitingDetail. Never invent an address, phone number, opening hours or service area, and never mark up reviews of the business itself. Edit profile source files, then git.propose kind page with the URL as target.',
    tools: ['seo.onpage.review', 'seo.findings.list', 'git.propose'],
    limits: { budgetKey: 'pageChange', actionType: 'pageChange' },
    seedVersion: 3,
  },
  'add-internal-links': {
    name: 'Add internal links',
    group: 'on-page',
    instructions:
      'Use seo.onpage.linkCandidates for the target URL. Add up to three internal links with descriptive, varied anchors from the returned sources, or fix a broken internal link to the correct live URL. git.propose kind page with targets listing each changed URL.',
    tools: ['seo.onpage.linkCandidates', 'git.propose'],
    limits: { budgetKey: 'pageChange', actionType: 'pageChange' },
    seedVersion: 2,
  },
  'resolve-cannibalization': {
    name: 'Resolve cannibalization',
    group: 'on-page',
    instructions:
      'Run seo.onpage.cannibalization, pick one pair, keep keepUrl and differentiate differentiateUrl using titles, headings and links only (never change URLs; redirect is a recommendation). git.propose kind page targeting both URLs.',
    tools: ['seo.onpage.cannibalization', 'git.propose'],
    limits: { budgetKey: 'pageChange', actionType: 'pageChange' },
    seedVersion: 2,
  },
  'find-gap-cluster': {
    name: 'Find a gap cluster',
    group: 'new-pages',
    instructions:
      'Call seo.newpage.gaps and pick one cluster with evidence (impressions and queries from the tool only).',
    tools: ['seo.newpage.gaps', 'seo.newpage.intentCheck'],
    seedVersion: 2,
  },
  'write-new-page': {
    name: 'Write a new page',
    group: 'new-pages',
    instructions:
      'Pick one gap cluster, run seo.newpage.intentCheck, then author one page following the profile conventions with unique title, meta description, H1, at least 300 words of body copy, at least two internal links in to the new URL, and a sitemap entry. git.propose with kind newPage, action budget newPage, and targets listing the new page URL.',
    tools: ['seo.newpage.intentCheck', 'git.propose'],
    limits: { budgetKey: 'newPage', actionType: 'newPage' },
    seedVersion: 2,
  },
  'snapshot-links-diff': {
    name: 'Snapshot links and diff',
    group: 'authority',
    instructions:
      'Call seo.links.snapshot (Search Console export via Chrome) then seo.links.diff for new and lost referring domains.',
    tools: ['seo.links.snapshot', 'seo.links.diff'],
    seedVersion: 2,
  },
  'find-qualifying-directory': {
    name: 'Find a qualifying directory',
    group: 'authority',
    instructions:
      'Read the directory site, then seo.directory.qualify with relevance and editorial-review evidence.',
    tools: ['seo.directory.qualify', 'seo.directory.submitDraft'],
    seedVersion: 2,
  },
  'find-unlinked-mentions': {
    name: 'Find unlinked mentions',
    group: 'authority',
    instructions:
      'From referring domains, press or partner pages (never Google results), record mentions with seo.mentions.find.',
    tools: ['seo.mentions.find'],
    seedVersion: 2,
  },
  'draft-outreach': {
    name: 'Draft outreach',
    group: 'authority',
    instructions:
      'Draft a first outreach email with seo.outreach.draft (includes opt-out line; approval queue).',
    tools: ['seo.outreach.draft'],
    limits: { budgetKey: 'outreach', actionType: 'outreach' },
    seedVersion: 2,
  },
  'follow-up-outreach': {
    name: 'Follow up outreach once',
    group: 'authority',
    instructions:
      'After seven days with no reply, one follow-up via seo.outreach.draft with contactKind follow_up.',
    tools: ['seo.outreach.draft'],
    limits: { budgetKey: 'outreach', actionType: 'outreach' },
    seedVersion: 2,
  },
  'recheck-observed-changes': {
    name: 'Recheck changes under observation',
    group: 'measurement',
    instructions: 'Review changes in observation and their latest verdicts.',
    tools: ['changes.list'],
  },
  'write-before-after': {
    name: 'Write before-and-after',
    group: 'measurement',
    instructions: 'Summarize before-and-after metrics for a completed change.',
    tools: ['store.read'],
  },
  'rediscover-site': {
    name: 'Rediscover the site',
    group: 'housekeeping',
    instructions:
      'Re-run discovery when the repo changed materially since the last profile.',
    tools: ['profile.write', 'store.read'],
  },
  'answer-messages': {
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