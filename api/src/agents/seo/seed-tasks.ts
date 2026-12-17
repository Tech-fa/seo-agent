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

const SECTION_3_META: Record<
  (typeof SEO_SECTION_3_TASK_SLUGS)[number],
  {
    name: string;
    group: string;
    instructions: string;
    tools?: string[];
    limits?: PackSeedTask['limits'];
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
    instructions: 'Review JSON-LD validation findings from the crawl.',
    tools: ['seo.findings.list'],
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
    instructions: 'Review on-page elements for a high-traffic URL.',
    tools: ['seo.onpage.review'],
  },
  'rewrite-title-meta': {
    name: 'Rewrite weak title or meta',
    group: 'on-page',
    instructions:
      'Rewrite title or meta description when CTR evidence supports it, then propose the change.',
    tools: ['seo.onpage.ctrGap', 'git.propose'],
    limits: { budgetKey: 'pageChange', actionType: 'pageChange' },
  },
  'add-missing-schema': {
    name: 'Add missing schema',
    group: 'on-page',
    instructions: 'Add valid JSON-LD that matches visible content.',
    tools: ['seo.onpage.review', 'git.propose'],
    limits: { budgetKey: 'pageChange', actionType: 'pageChange' },
  },
  'add-internal-links': {
    name: 'Add internal links',
    group: 'on-page',
    instructions: 'Add or fix internal links with descriptive anchors.',
    tools: ['seo.onpage.linkCandidates', 'git.propose'],
    limits: { budgetKey: 'pageChange', actionType: 'pageChange' },
  },
  'resolve-cannibalization': {
    name: 'Resolve cannibalization',
    group: 'on-page',
    instructions:
      'Differentiate competing pages on the same queries without changing URLs.',
    tools: ['seo.onpage.cannibalization', 'git.propose'],
    limits: { budgetKey: 'pageChange', actionType: 'pageChange' },
  },
  'find-gap-cluster': {
    name: 'Find a gap cluster',
    group: 'new-pages',
    instructions:
      'Find query clusters with enough impressions that need a new page.',
    tools: ['seo.new.gapClusters'],
  },
  'write-new-page': {
    name: 'Write a new page',
    group: 'new-pages',
    instructions:
      'Author a substantive new page, link it internally, and update the sitemap.',
    tools: ['git.propose'],
    limits: { budgetKey: 'newPage', actionType: 'newPage' },
  },
  'snapshot-links-diff': {
    name: 'Snapshot links and diff',
    group: 'authority',
    instructions: 'Snapshot the Search Console links export and diff domains.',
    tools: ['browser.download'],
  },
  'find-qualifying-directory': {
    name: 'Find a qualifying directory',
    group: 'authority',
    instructions: 'Record an editorial directory candidate with evidence.',
    tools: ['seo.outreach.directories'],
  },
  'find-unlinked-mentions': {
    name: 'Find unlinked mentions',
    group: 'authority',
    instructions: 'Find brand mentions without links and a contact path.',
    tools: ['seo.outreach.mentions'],
  },
  'draft-outreach': {
    name: 'Draft outreach',
    group: 'authority',
    instructions: 'Draft a first outreach email for approval.',
    tools: ['mail.send'],
    limits: { budgetKey: 'outreach', actionType: 'outreach' },
  },
  'follow-up-outreach': {
    name: 'Follow up outreach once',
    group: 'authority',
    instructions: 'Send one follow-up after seven days with no reply.',
    tools: ['mail.send'],
    limits: { budgetKey: 'outreach', actionType: 'outreach' },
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
  ...SEO_SECTION_3_TASK_SLUGS.map((slug) => {
    const meta = SECTION_3_META[slug];
    return task(
      slug,
      meta.name,
      meta.group,
      meta.instructions,
      meta.tools ?? [...BASE_TOOLS],
      meta.limits,
    );
  }),
];