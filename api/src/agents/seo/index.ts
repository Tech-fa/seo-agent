import { defineAgentPack } from '../../core/sdk';
import {
  runSearchConsoleJob,
  searchConsoleTools,
  summarizeSearchConsoleRankings,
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
import { analyticsTools, runGa4AnalyticsJob } from './analytics';
import {
  indexCoverageTools,
  runIndexFollowupsJob,
  runSitemapStaleSubmitJob,
  summarizeIndexCoverage,
} from './index-coverage';
import { onpageTools } from './onpage';
import { newPageTools } from './newpage';
import { writeNewPageTaskEligibility } from './newpage/budget-slot';
import { authorityTools, directorySubmissionExecutor } from './authority';
import { SEO_DIRECTORY_SUBMISSION_ACTION } from './authority/types';
import {
  getLeadTracking,
  keyEventsAreMeasured,
  leadTrackingTools,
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
  ],
  settingsSchema: seoSettingsSchema,
  profileSchema: seoProfileSchema,
  seedTasks: seoSeedTasks,
  evaluators: [seoPageRankEvaluator, seoNewPageRankEvaluator],
  seedViews: [
    seoOverviewSeedView,
    {
      slug: 'technical-findings',
      title: 'Technical findings',
      seedVersion: 1,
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
            columns: ['category', 'severity', 'url', 'recommendation', 'evidence'],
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
            columns: [
              'path',
              'date',
              'sessionsOrganic',
              'keyEventsOrganic',
              'sessionsTotal',
              'keyEventsTotal',
            ],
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
    ...seoCrawlTools,
    ...experienceTools,
    ...analyticsTools,
    ...leadTrackingTools,
    ...indexCoverageTools,
    ...onpageTools,
    ...newPageTools,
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
      id: 'sitemap-stale-submit',
      schedule: '0 8 * * *',
      run: runSitemapStaleSubmitJob,
    },
  ],
  viewableCollections: [
    { name: 'rankings', description: 'Search Console page × query × date' },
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
      unmeasuredFields: (ctx) =>
        keyEventsAreMeasured(getLeadTracking(ctx.store, ctx.instanceId).status)
          ? []
          : ['keyEventsOrganic', 'keyEventsTotal'],
    },
    { name: 'lead_tracking', description: 'Whether the site records its leads' },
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
        'Allow at most one new page draft or change per week (write-new-page task)',
      check: (ctx) => writeNewPageTaskEligibility(ctx),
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