import type {
  AgentPack,
  PackContactLedgerRule,
  PackActionExecutor,
  PackActionType,
  PackBudget,
  PackClaimReviewer,
  PackEligibilityRule,
  PackEvaluator,
  PackGuardRule,
  PackHeadlineProvider,
  PackJob,
  PackSeedTask,
  PackSeedView,
  PackSummaryProvider,
  PackWeeklySummaryProvider,
  PackToolDefinition,
  PackViewableCollection,
} from '../sdk/pack-types';

export interface RegisteredPackState {
  kindId: string;
  source: 'code' | 'data';
  enabled: boolean;
  version: string;
  problems: string[];
}

export interface RegisteredPackContributions {
  settingsSchema?: Record<string, unknown>;
  profileSchema?: Record<string, unknown>;
  seedTasks: PackSeedTask[];
  tools: (PackToolDefinition & { namespacedName: string; shareable?: boolean })[];
  summaryProviders: (PackSummaryProvider & { namespacedId: string })[];
  headlineProvider?: PackHeadlineProvider;
  weeklySummaryProvider?: PackWeeklySummaryProvider;
  guardRules: (PackGuardRule & { namespacedId: string })[];
  claimReviewer?: PackClaimReviewer;
  actionTypes: (PackActionType & { namespacedId: string; namespacedBudgetKey?: string })[];
  actionExecutors: (PackActionExecutor & { namespacedActionTypeId: string })[];
  budgets: (PackBudget & { namespacedKey: string })[];
  evaluators: (PackEvaluator & { namespacedChangeKind: string })[];
  discoveryTaskSlug?: string;
  seedViews: PackSeedView[];
  viewableCollections: (PackViewableCollection & { namespacedName: string })[];
  jobs: (PackJob & { namespacedId: string })[];
  eligibilityRules: (PackEligibilityRule & { namespacedId: string })[];
}

export interface RegisteredAgentPack {
  manifest: AgentPack['manifest'];
  contactLedgerRule?: PackContactLedgerRule;
  state: RegisteredPackState;
  contributions: RegisteredPackContributions;
}