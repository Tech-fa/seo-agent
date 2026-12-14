import type { IEventsService } from '../store/events.service.interface';
import type { IStoreService } from '../store/store.service.interface';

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
  /** Glob URL patterns this kind refuses in browser.open (FR-BRW-04). */
  blockedUrlPatterns?: string[];
}

export interface PackSeedTaskLimits {
  cooldownHours?: number;
  budgetKey?: string;
  actionType?: string;
  requiresData?: string[];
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

export interface PackToolContext {
  store: IStoreService;
  events: IEventsService;
  workspaceId: string;
  instanceId: string;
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

export interface PackGuardContext {
  workspacePath: string;
  diff: string;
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

export interface PackChangeContext {
  store: IStoreService;
  workspaceId: string;
  instanceId: string;
  changeId: string;
}

export type PackChangeVerdict = 'keep' | 'revert' | 'inconclusive';

export interface PackEvaluator {
  changeKind: string;
  /** Max deleted files allowed for this change kind (default 0, D3). */
  maxDeletions?: number;
  baseline: (ctx: PackChangeContext) => Promise<Record<string, unknown>>;
  isLive: (ctx: PackChangeContext) => Promise<boolean>;
  window: (
    ctx: PackChangeContext,
  ) => Promise<{ startAt: string; endAt: string }>;
  verdict: (ctx: PackChangeContext) => Promise<PackChangeVerdict>;
}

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