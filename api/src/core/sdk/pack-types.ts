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
  /** A workspace file as last committed, so uncommitted edits cannot pass for site content. */
  readCommittedFile?: (path: string) => Promise<string | null>;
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
  /** Active pass run; absent outside a pass. */
  runId?: string;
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

/** The pack's own part of the weekly summary email, made from stored data. */
export interface PackWeeklySummaryProvider {
  title: string;
  /** An empty list leaves the part out. */
  lines: (ctx: PackSummaryContext) => Promise<string[]>;
}

export interface PackGuardContext {
  workspacePath: string;
  diff: string;
  entries?: PackGuardDiffEntry[];
  /** Kind of the change, also when an approved draft is applied after the pass. */
  changeKind?: string;
  /** Instance profile document (platform field map); packs read their discovery shape from `.value`. */
  instanceProfile?: Record<string, { value?: unknown }>;
  /** Optional pack-specific guard inputs (e.g. SEO rankings rows for URL rules). */
  guardSupplement?: Record<string, unknown>;
}

/** A factual statement in a proposed change and the evidence the agent gives for it. */
export interface PackProposedClaim {
  text: string;
  source?: string;
}

export type PackClaimStatus =
  | 'sourced'
  /** The agent listed the claim without a known source. */
  | 'no_source'
  /** The named source does not say this. */
  | 'source_mismatch'
  /** Found in the change, but the agent did not list it. */
  | 'not_listed'
  /** `text` is a changed file whose content the check cannot read. */
  | 'not_checked';

export interface PackReviewedClaim {
  text: string;
  status: PackClaimStatus;
  sourceKind?: string;
  sourceFrom?: string;
  sourceText?: string;
}

/**
 * Checks the factual claims of a proposed change before it is committed.
 * Returns null when the change needs no such check. A checked change always goes
 * to the owner, because no check finds every claim.
 * `guardSupplement.previousSources` holds the committed content of changed files.
 */
export type PackClaimReviewer = (
  ctx: PackGuardContext,
) => PackReviewedClaim[] | null;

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
  PackChangeWindow,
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

export interface PackViewableCollectionContext {
  store: IStoreService;
  workspaceId: string;
  instanceId: string;
}

export interface PackViewableCollection {
  name: string;
  description?: string;
  /**
   * Number fields that nothing records for this instance right now. Views show
   * their zeros as "not measured".
   */
  unmeasuredFields?: (ctx: PackViewableCollectionContext) => string[];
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
  weeklySummaryProvider?: PackWeeklySummaryProvider;
  guardRules?: PackGuardRule[];
  claimReviewer?: PackClaimReviewer;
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