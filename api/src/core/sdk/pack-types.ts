import type { IBrowserService } from '../browser/browser.service.interface';
import type { IConnectionsService } from '../connections/connections.service.interface';
import type { IEventsService } from '../store/events.service.interface';
import type { IInstancesService } from '../instances/instances.service.interface';
import type { OutboundMailDraft } from '../mail/mail.service.interface';
import type { IStoreService } from '../store/store.service.interface';
import type { PackEvaluator } from './evaluator';

export type ApprovalMode = 'auto' | 'approve';

export type PackCapability =
  | 'browser'
  | 'connections'
  | 'git'
  | 'mail'
  | 'store';

export interface PackConnectionRequirement {
  provider: string;
  scopes: string[];
}

export interface PackManifest {
  id: string;
  name: string;
  version: string;
  description: string;
  rolePrompt: string;
  /** Glob patterns (e.g. `https://blocked.example/*`) refused by browser.open for this kind. */
  blockedUrlPatterns?: string[];
  requires: {
    git?: boolean;
    connections?: PackConnectionRequirement[];
    capabilities?: PackCapability[];
  };
}

export interface PackSeedTaskLimits {
  cooldownHours?: number;
  budgetKey?: string;
  actionType?: string;
  requiresData?: string[];
  /** URLs or paths this task may touch; used for change target locks. */
  targets?: string[];
}

export interface PackSeedTask {
  slug: string;
  name: string;
  group?: string;
  instructions: string;
  doneLooksLike?: string;
  allowedTools?: string[];
  limits?: PackSeedTaskLimits;
  seedVersion: number;
  enabled?: boolean;
}

export interface PackToolServices {
  browser?: IBrowserService;
  /** Throws when the platform would refuse to send this email. */
  checkOutboundMail?: (draft: OutboundMailDraft) => void;
  /** Queue a pack action type (local id) for the owner and end the pass as `needs_approval`. */
  requestApproval?: (input: {
    actionTypeId: string;
    summary: string;
    draft: Record<string, unknown>;
  }) => { approvalId: string };
}

export interface PackToolContext {
  store: IStoreService;
  events: IEventsService;
  workspaceId: string;
  instanceId: string;
  /** Instance profile field map (`profile.read` shape). */
  profile?: Record<string, { value?: unknown }>;
  services?: PackToolServices;
  connections?: IConnectionsService;
  instances?: IInstancesService;
}

export interface PackToolDefinition<TInput = Record<string, unknown>> {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  readOnly?: boolean;
  /** When true, data-defined agents may reference this tool. */
  shareable?: boolean;
  /** Read-only access across the workspace for pack collections. */
  workspaceWide?: boolean;
  handler: (ctx: PackToolContext, input: TInput) => Promise<unknown>;
}

export interface PackSummaryContext {
  store: IStoreService;
  workspaceId: string;
  instanceId: string;
}

export interface PackSummaryProvider {
  id: string;
  title: string;
  summarize: (ctx: PackSummaryContext) => Promise<string>;
}

export interface PackGuardDiffEntry {
  path: string;
  previousPath?: string;
  change: 'added' | 'modified' | 'deleted' | 'renamed';
}

export type PackHeadlineTrend = 'up' | 'down' | 'flat';

export interface PackHeadlineMetric {
  label: string;
  value: string;
  trend: PackHeadlineTrend;
}

export interface PackHeadlineProvider {
  headline: (ctx: PackSummaryContext) => Promise<PackHeadlineMetric>;
}

export interface PackGuardContext {
  workspacePath: string;
  diff: string;
  entries?: PackGuardDiffEntry[];
  /** Instance profile document (platform field map); packs read their discovery shape from `.value`. */
  instanceProfile?: Record<string, { value?: unknown }>;
  /** Optional pack-specific guard inputs (e.g. SEO rankings rows for URL rules). */
  guardSupplement?: Record<string, unknown>;
}

export interface PackGuardRule {
  id: string;
  description: string;
  mandatory?: boolean;
  check: (ctx: PackGuardContext) => boolean | Promise<boolean>;
}

import type { PackActionExecutor } from './action-executor';

export type {
  PackActionExecutor,
  PackActionExecutorContext,
  PackActionExecutorResult,
} from './action-executor';

export interface PackActionType {
  id: string;
  label: string;
  defaultApproval: ApprovalMode;
  budgetKey?: string;
}

export interface PackBudget {
  key: string;
  period: 'day' | 'week';
  default: number;
}

export interface PackContactLedgerRule {
  firstContactPerDomain?: boolean;
  followUps?: number;
  followUpAfterDays?: number;
}

export type {
  PackChangeContext,
  PackChangeEvidence,
  PackChangeSnapshot,
  PackChangeVerdict,
  PackChangeVerdictOutcome,
  PackEvaluator,
} from './evaluator';

export interface PackDiscoveryTaskRef {
  taskSlug: string;
}

export interface PackSeedView {
  slug: string;
  title: string;
  seedVersion: number;
  body: Record<string, unknown>;
}

export interface PackViewableCollection {
  name: string;
  description?: string;
}

export interface PackJobContext {
  store: IStoreService;
  events: IEventsService;
  connections?: IConnectionsService;
  instances?: IInstancesService;
  /** Set by the platform job runner for scheduled pack jobs. */
  jobTrigger?: 'startup' | 'cron';
}

export interface PackJob {
  id: string;
  schedule: string;
  run: (ctx: PackJobContext) => Promise<void>;
}

export interface PackEligibilityContext {
  store: IStoreService;
  workspaceId: string;
  instanceId: string;
  taskId: string;
}

export interface PackEligibilityRule {
  id: string;
  description: string;
  check: (ctx: PackEligibilityContext) => boolean | Promise<boolean>;
}

export interface AgentPack {
  sdkVersion: number;
  manifest: PackManifest;
  /** Outbound mail ledger limits for this kind (defaults in platform mail module). */
  contactLedgerRule?: PackContactLedgerRule;
  settingsSchema?: Record<string, unknown>;
  profileSchema?: Record<string, unknown>;
  seedTasks?: PackSeedTask[];
  tools?: PackToolDefinition[];
  summaryProviders?: PackSummaryProvider[];
  headlineProvider?: PackHeadlineProvider;
  guardRules?: PackGuardRule[];
  actionTypes?: PackActionType[];
  actionExecutors?: PackActionExecutor[];
  budgets?: PackBudget[];
  evaluators?: PackEvaluator[];
  discoveryTask?: PackDiscoveryTaskRef;
  seedViews?: PackSeedView[];
  viewableCollections?: PackViewableCollection[];
  jobs?: PackJob[];
  eligibilityRules?: PackEligibilityRule[];
}

export type AgentPackInput = Omit<AgentPack, 'sdkVersion'> & {
  sdkVersion?: number;
};