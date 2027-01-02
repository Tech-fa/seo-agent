import { defineAgentPack } from '../../core/sdk';
import {
  runSearchConsoleJob,
  searchConsoleTools,
  searchReportTools,
  summarizeSearchConsoleRankings,
  seoWeeklySummaryProvider,
} from './search-console';
import { rediscoveryEligibilityRule } from './discovery';
import { seoGuardRules } from './guard';
import { computeSeoHeadline } from './headline';
import { seoProfileSchema } from './profile-schema';
import { SEO_DISCOVERY_TASK_SLUG } from './seed-catalog';
import { seoSeedTasks } from './seed-tasks';
import { seoCrawlTools } from './crawl/tools';
import {
  seoNewPageRankEvaluator,
  seoOverviewSeedView,
  seoPageRankEvaluator,
} from './evaluator';
import { experienceTools } from './experience';
import { aiVisibilitySeedView } from './ai-visibility-view';
import { analyticsTools, runGa4AnalyticsJob } from './analytics';
import {
  indexCoverageTools,
  runChangedPageInspectionsJob,
  runIndexFollowupsJob,
  runSitemapStaleSubmitJob,
  summarizeIndexCoverage,
} from './index-coverage';
import { declineTools } from './declines/tools';
import { onpageTools } from './onpage';
import {
  newPageProofTools,
  newPageQuestionEligibility,
  newPageTools,
  reviewNewPageClaims,
  saveOwnerAnswers,
  SEO_NEWPAGE_QUESTION_ACTION,
} from './newpage';
import { writeNewPageTaskEligibility } from './newpage/budget-slot';
import { authorityTools, directorySubmissionExecutor } from './authority';
import { SEO_DIRECTORY_SUBMISSION_ACTION } from './authority/types';
import {
  getLeadTracking,
  leadTrackingTools,
  unmeasuredKeyEvents,
} from './lead-tracking';
import { seoSettingsSchema } from './settings-schema';

const seoPack = defineAgentPack({
  manifest: {
    id: 'seo',
    name: 'SEO agent',
    version: '0.1.0',
    description:
      'An SEO employee for a site repo: discovery, guarded on-page edits, index, outreach and measurement.',
    rolePrompt:
      'You are an SEO specialist for this site. Work from the instance profile, Search Console data and tasks in the catalog. Never use link-disavow tools, never use the Indexing API, and never scrape Google result pages.',
    blockedUrlPatterns: [
      'https://www.google.com/search*',
      'https://google.com/search*',
    ],
    requires: {
      git: true,
      connections: [
        {
          provider: 'google',
          scopes: [
            'https://www.googleapis.com/auth/webmasters',
            'https://www.googleapis.com/auth/analytics.readonly',
          ],
        },
      ],
      capabilities: ['browser', 'mail', 'git'],
    },
  },
  contactLedgerRule: {
    firstContactPerDomain: true,
    followUps: 1,
    followUpAfterDays: 7,
  },
  actionExecutors: [
    {
      actionTypeId: SEO_DIRECTORY_SUBMISSION_ACTION,
      execute: directorySubmissionExecutor,
    },
    {
      actionTypeId: SEO_NEWPAGE_QUESTION_ACTION,
      execute: saveOwnerAnswers,
    },
  ],
  settingsSchema: seoSettingsSchema,
  profileSchema: seoProfileSchema,
  seedTasks: seoSeedTasks,
  evaluators: [seoPageRankEvaluator, seoNewPageRankEvaluator],
  seedViews: [
    seoOverviewSeedView,
    aiVisibilitySeedView,
    {
      slug: 'technical-findings',
      title: 'Technical findings',
      seedVersion: 2,
      body: {
        widgets: [
          {
            type: 'table',
            title: 'Open findings',
            query: {
              collection: 'seo_findings',
              filter: [{ path: 'state', op: 'eq', value: 'open' }],
              sort: [{ path: 'severity', direction: 'desc' }],
              limit: 100,
            },
            options: {
              columns: ['category', 'severity', 'url', 'recommendation', 'evidence'],
            },
          },
        ],
      },
    },
    {
      slug: 'landing-conversions',
      title: 'Landing page conversions',
      seedVersion: 2,
      body: {
        widgets: [
          {
            type: 'list',
            title: 'Does this site track its leads?',
            query: { collection: 'seo_lead_tracking', limit: 1 },
            options: {
              labelField: 'advice',
              emptyText: 'Not checked yet. The check runs once a day.',
            },
          },
          {
            type: 'table',
            title: 'Key events by landing page (28 days)',
            query: {
              collection: 'seo_analytics',
              sort: [{ path: 'keyEventsOrganic', direction: 'desc' }],
              limit: 50,
            },
            options: {
              columns: [
                'path',
                'date',
                'sessionsOrganic',
                'keyEventsOrganic',
                'sessionsTotal',
                'keyEventsTotal',
              ],
            },
          },
        ],
      },
    },
  ],
  headlineProvider: {
    headline: async (ctx) => {
      const metric = computeSeoHeadline(ctx.store, ctx.instanceId);
      return {
        label: metric.label,
        value: String(metric.value),
        trend:
          metric.trend > 0 ? 'up' : metric.trend < 0 ? 'down' : ('flat' as const),
      };
    },
  },
  weeklySummaryProvider: seoWeeklySummaryProvider,
  summaryProviders: [
    {
      id: 'rankings',
      title: 'Rankings',
      summarize: summarizeSearchConsoleRankings,
    },
    {
      id: 'findings',
      title: 'Findings',
      summarize: async (ctx) => {
        const count = ctx.store.count('seo_findings', {
          filters: [{ path: 'state', op: 'eq', value: 'open' }],
        });
        return `Open technical findings: ${count}`;
      },
    },
    {
      id: 'lead_tracking',
      title: 'Lead tracking',
      summarize: async (ctx) =>
        getLeadTracking(ctx.store, ctx.instanceId).message,
    },
    {
      id: 'index_state',
      title: 'Index state',
      summarize: summarizeIndexCoverage,
    },
    {
      id: 'changes_observation',
      title: 'Changes under observation',
      summarize: async (ctx) => {
        const changes = ctx.store.find('changes', {
          filters: [
            { path: 'instanceId', op: 'eq', value: ctx.instanceId },
            { path: 'state', op: 'eq', value: 'observing' },
          ],
          limit: 20,
        });
        return `Changes observing: ${changes.length}`;
      },
    },
    {
      id: 'contacts',
      title: 'Contact ledger',
      summarize: async (ctx) => {
        const count = ctx.store.count('contacts', {
          instanceId: ctx.instanceId,
        });
        return `Outreach contacts logged: ${count}`;
      },
    },
  ],
  guardRules: seoGuardRules,
  claimReviewer: reviewNewPageClaims,
  actionTypes: [
    {
      id: 'pageChange',
      label: 'On-page change',
      defaultApproval: 'auto',
      budgetKey: 'pageChange',
    },
    {
      id: 'newPage',
      label: 'New page',
      defaultApproval: 'approve',
      budgetKey: 'newPage',
    },
    {
      id: SEO_NEWPAGE_QUESTION_ACTION,
      label: 'Question about a new page',
      defaultApproval: 'approve',
    },
    {
      id: 'directorySubmission',
      label: 'Directory submission',
      defaultApproval: 'approve',
    },
    {
      id: 'outreach',
      label: 'Outreach email',
      defaultApproval: 'approve',
      budgetKey: 'outreach',
    },
    {
      id: 'requestIndexing',
      label: 'Request indexing',
      defaultApproval: 'auto',
      budgetKey: 'indexRequest',
    },
  ],
  budgets: [
    { key: 'pageChange', period: 'day', default: 2 },
    { key: 'newPage', period: 'week', default: 1 },
    { key: 'outreach', period: 'day', default: 3 },
    { key: 'indexRequest', period: 'day', default: 10 },
  ],
  discoveryTask: { taskSlug: SEO_DISCOVERY_TASK_SLUG },
  tools: [
    ...searchConsoleTools,
    ...searchReportTools,
    ...declineTools,
    ...seoCrawlTools,
    ...experienceTools,
    ...analyticsTools,
    ...leadTrackingTools,
    ...indexCoverageTools,
    ...onpageTools,
    ...newPageTools,
    ...newPageProofTools,
    ...authorityTools,
  ],
  jobs: [
    {
      id: 'search-console-pull',
      schedule: '0 6 * * *',
      run: runSearchConsoleJob,
    },
    {
      id: 'ga4-analytics-pull',
      schedule: '0 6 * * *',
      run: runGa4AnalyticsJob,
    },
    {
      id: 'index-followups',
      schedule: '30 7 * * *',
      run: runIndexFollowupsJob,
    },
    {
      // After the follow-ups, so that a page they inspected is not inspected twice.
      id: 'changed-page-inspections',
      schedule: '45 7 * * *',
      run: runChangedPageInspectionsJob,
    },
    {
      id: 'sitemap-stale-submit',
      schedule: '0 8 * * *',
      run: runSitemapStaleSubmitJob,
    },
  ],
  viewableCollections: [
    {
      name: 'rankings',
      description: 'Search Console page × query × date, without the queries Google hides',
    },
    {
      name: 'site_totals',
      description: 'Search Console totals of the property by date, hidden queries included',
    },
    {
      name: 'page_totals',
      description: 'Search Console page × date, hidden queries included',
    },
    { name: 'findings', description: 'Technical SEO findings' },
    { name: 'index_state', description: 'URL index inspection snapshots' },
    { name: 'index_coverage', description: 'Index coverage reports' },
    { name: 'index_decisions', description: 'Per-URL index / exclude decisions' },
    { name: 'index_followups', description: 'Post-request indexing confirmations' },
    { name: 'sitemap_tracking', description: 'Sitemap hash and submission state' },
    { name: 'pages', description: 'Crawl page facts' },
    { name: 'crawls', description: 'Crawl run metadata' },
    { name: 'psi', description: 'PageSpeed Insights CrUX and lab snapshots' },
    {
      name: 'analytics',
      description: 'GA4 sessions and key events by landing page',
      unmeasuredFields: unmeasuredKeyEvents('keyEventsOrganic', 'keyEventsTotal'),
    },
    { name: 'lead_tracking', description: 'Whether the site records its leads' },
    { name: 'ai_crawlers', description: 'Which AI crawlers robots.txt allows, at the last crawl' },
    {
      name: 'ai_visit_sources',
      description: 'Visits by AI assistant, last 28 days',
      unmeasuredFields: unmeasuredKeyEvents('keyEvents'),
    },
    {
      name: 'ai_visit_pages',
      description: 'Landing pages with most visits from AI assistants, last 28 days',
      unmeasuredFields: unmeasuredKeyEvents('keyEvents'),
    },
    {
      name: 'ai_visit_days',
      description: 'Visits from AI assistants by date and landing page',
      unmeasuredFields: unmeasuredKeyEvents('keyEvents'),
    },
    { name: 'links', description: 'Search Console links snapshots' },
    { name: 'directories', description: 'Qualified directory candidates' },
    { name: 'mentions', description: 'Unlinked brand mentions with contacts' },
  ],
  eligibilityRules: [
    {
      id: 'rediscovery-file-threshold',
      description:
        'Rediscover only when more than 20 files changed since last discovery',
      check: rediscoveryEligibilityRule,
    },
    {
      id: 'newpage-weekly-slot',
      description:
        'Allow at most one new page draft or change per week (write_new_page task)',
      check: (ctx) => writeNewPageTaskEligibility(ctx),
    },
    {
      id: 'newpage-open-question',
      description:
        'Wait for the owner before writing a new page while a question about one is open',
      check: (ctx) => newPageQuestionEligibility(ctx),
    },
  ],
});

export default seoPack;
export { computeSeoHeadline } from './headline';
export {
  inspectSeoGuard,
  seoGuardAllowsChange,
  SEO_GUARD_RULE_IDS,
} from './guard';
export {
  isRediscoveryEligible,
  profileValidationErrors,
  validateSeoDiscoveryProfile,
} from './discovery';
export { SEO_SECTION_3_TASK_SLUGS } from './seed-catalog';