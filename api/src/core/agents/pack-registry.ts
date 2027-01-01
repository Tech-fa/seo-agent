import type { AgentPack, PackSeedTask, PackSeedView } from '../sdk/pack-types';
import {
  namespaceActionTypeId,
  namespaceBudgetKey,
  namespaceCollection,
  namespaceEligibilityRuleId,
  namespaceEvaluatorChangeKind,
  namespaceGuardRuleId,
  namespaceJobId,
  namespaceSummaryProviderId,
  namespaceToolName,
} from './namespacing';
import { validateAgentPack } from './pack-validator';
import { dataDefinedToRegisteredPack } from './data-defined.pack';
import type { DataDefinedKindRecord } from './data-defined.types';
import type {
  RegisteredAgentPack,
  RegisteredPackContributions,
  RegisteredPackState,
} from './registered-pack';

export type { RegisteredPackState };

function namespacePack(pack: AgentPack): RegisteredAgentPack {
  const kindId = pack.manifest.id;

  const tools = (pack.tools ?? []).map((tool) => ({
    ...tool,
    namespacedName: namespaceToolName(kindId, tool.name),
    shareable: tool.shareable ?? false,
  }));

  const summaryProviders = (pack.summaryProviders ?? []).map((provider) => ({
    ...provider,
    namespacedId: namespaceSummaryProviderId(kindId, provider.id),
  }));

  const guardRules = (pack.guardRules ?? []).map((rule) => ({
    ...rule,
    namespacedId: namespaceGuardRuleId(kindId, rule.id),
  }));

  const actionTypes = (pack.actionTypes ?? []).map((action) => ({
    ...action,
    namespacedId: namespaceActionTypeId(kindId, action.id),
    namespacedBudgetKey: action.budgetKey
      ? namespaceBudgetKey(kindId, action.budgetKey)
      : undefined,
  }));

  const actionExecutors = (pack.actionExecutors ?? []).map((executor) => ({
    ...executor,
    namespacedActionTypeId: namespaceActionTypeId(kindId, executor.actionTypeId),
  }));

  const budgets = (pack.budgets ?? []).map((budget) => ({
    ...budget,
    namespacedKey: namespaceBudgetKey(kindId, budget.key),
  }));

  const evaluators = (pack.evaluators ?? []).map((evaluator) => ({
    ...evaluator,
    namespacedChangeKind: namespaceEvaluatorChangeKind(
      kindId,
      evaluator.changeKind,
    ),
  }));

  const viewableCollections = (pack.viewableCollections ?? []).map(
    (collection) => ({
      ...collection,
      namespacedName: namespaceCollection(kindId, collection.name),
    }),
  );

  const jobs = (pack.jobs ?? []).map((job) => ({
    ...job,
    namespacedId: namespaceJobId(kindId, job.id),
  }));

  const eligibilityRules = (pack.eligibilityRules ?? []).map((rule) => ({
    ...rule,
    namespacedId: namespaceEligibilityRuleId(kindId, rule.id),
  }));

  // Only the pack's own tools get the kind prefix: a seed task may also list
  // platform tools (git.propose) or a name already prefixed (seo.crawl_run),
  // and prefixing those made "seo.git.propose" and "seo.seo.crawl_run".
  const localToolNames = new Set((pack.tools ?? []).map((tool) => tool.name));
  const seedTasks: PackSeedTask[] = (pack.seedTasks ?? []).map((task) => ({
    ...task,
    allowedTools: task.allowedTools?.map((name) =>
      localToolNames.has(name) ? namespaceToolName(kindId, name) : name,
    ),
    limits: task.limits
      ? {
          ...task.limits,
          budgetKey: task.limits.budgetKey
            ? namespaceBudgetKey(kindId, task.limits.budgetKey)
            : undefined,
          actionType: task.limits.actionType
            ? namespaceActionTypeId(kindId, task.limits.actionType)
            : undefined,
        }
      : undefined,
  }));

  const contributions: RegisteredPackContributions = {
    settingsSchema: pack.settingsSchema,
    profileSchema: pack.profileSchema,
    seedTasks,
    tools,
    summaryProviders,
    headlineProvider: pack.headlineProvider,
    weeklySummaryProvider: pack.weeklySummaryProvider,
    guardRules,
    claimReviewer: pack.claimReviewer,
    actionTypes,
    actionExecutors,
    budgets,
    evaluators,
    discoveryTaskSlug: pack.discoveryTask?.taskSlug,
    seedViews: pack.seedViews ?? [],
    viewableCollections,
    jobs,
    eligibilityRules,
  };

  const state: RegisteredPackState = {
    kindId,
    source: 'code',
    enabled: true,
    version: pack.manifest.version,
    problems: [],
  };

  return {
    manifest: pack.manifest,
    contactLedgerRule: pack.contactLedgerRule,
    state,
    contributions,
  };
}

export class PackRegistry {
  private readonly byKind = new Map<string, RegisteredAgentPack>();
  private readonly disabled = new Map<string, RegisteredPackState>();

  register(raw: unknown): RegisteredPackState {
    const result = validateAgentPack(raw);
    if (!result.ok) {
      const kindId = result.kindId ?? `invalid-${this.disabled.size + 1}`;
      const state: RegisteredPackState = {
        kindId,
        source: 'code',
        enabled: false,
        version: '0',
        problems: result.problems,
      };
      this.disabled.set(kindId, state);
      this.byKind.delete(kindId);
      return state;
    }

    const registered = namespacePack(result.pack);
    this.disabled.delete(registered.state.kindId);
    this.byKind.set(registered.state.kindId, registered);
    return registered.state;
  }

  registerAll(packs: unknown[]): RegisteredPackState[] {
    return packs.map((pack) => this.register(pack));
  }

  getRegistered(kindId: string): RegisteredAgentPack | null {
    return this.byKind.get(kindId) ?? null;
  }

  getState(kindId: string): RegisteredPackState | null {
    const enabled = this.byKind.get(kindId);
    if (enabled) return enabled.state;
    return this.disabled.get(kindId) ?? null;
  }

  listStates(): RegisteredPackState[] {
    const states = [...this.byKind.values()].map((p) => p.state);
    for (const state of this.disabled.values()) {
      if (!this.byKind.has(state.kindId)) {
        states.push(state);
      }
    }
    return states.sort((a, b) => a.kindId.localeCompare(b.kindId));
  }

  listRegistered(): RegisteredAgentPack[] {
    return [...this.byKind.values()];
  }

  listEnabled(): RegisteredAgentPack[] {
    return this.listRegistered().filter((pack) => pack.state.enabled);
  }

  setEnabled(kindId: string, enabled: boolean): RegisteredPackState | null {
    const pack = this.byKind.get(kindId);
    if (pack) {
      pack.state.enabled = enabled;
      return pack.state;
    }
    const invalid = this.disabled.get(kindId);
    if (invalid) {
      invalid.enabled = enabled;
      return invalid;
    }
    return null;
  }

  registerDataDefined(record: DataDefinedKindRecord): RegisteredPackState {
    const registered = dataDefinedToRegisteredPack(record);
    if (!registered.state.enabled) {
      this.disabled.set(record.kindId, registered.state);
      this.byKind.delete(record.kindId);
      return registered.state;
    }
    this.disabled.delete(record.kindId);
    this.byKind.set(record.kindId, registered);
    return registered.state;
  }

  unregisterDataDefined(kindId: string): void {
    this.byKind.delete(kindId);
    this.disabled.delete(kindId);
  }

  getTools(kindId: string) {
    return this.byKind.get(kindId)?.contributions.tools ?? [];
  }

  getSeedTasks(kindId: string) {
    return this.byKind.get(kindId)?.contributions.seedTasks ?? [];
  }

  getSummaryProviders(kindId: string) {
    return this.byKind.get(kindId)?.contributions.summaryProviders ?? [];
  }

  getHeadlineProvider(kindId: string) {
    return this.byKind.get(kindId)?.contributions.headlineProvider;
  }

  getWeeklySummaryProvider(kindId: string) {
    return this.byKind.get(kindId)?.contributions.weeklySummaryProvider;
  }

  getGuardRules(kindId: string) {
    return this.byKind.get(kindId)?.contributions.guardRules ?? [];
  }

  getClaimReviewer(kindId: string) {
    return this.byKind.get(kindId)?.contributions.claimReviewer;
  }

  getActionTypes(kindId: string) {
    return this.byKind.get(kindId)?.contributions.actionTypes ?? [];
  }

  getActionExecutors(kindId: string) {
    return this.byKind.get(kindId)?.contributions.actionExecutors ?? [];
  }

  getBudgets(kindId: string) {
    return this.byKind.get(kindId)?.contributions.budgets ?? [];
  }

  getEvaluators(kindId: string) {
    return this.byKind.get(kindId)?.contributions.evaluators ?? [];
  }

  getSeedViews(kindId: string): PackSeedView[] {
    return this.byKind.get(kindId)?.contributions.seedViews ?? [];
  }

  getViewableCollections(kindId: string) {
    return this.byKind.get(kindId)?.contributions.viewableCollections ?? [];
  }

  getJobs(kindId: string) {
    return this.byKind.get(kindId)?.contributions.jobs ?? [];
  }

  getEligibilityRules(kindId: string) {
    return this.byKind.get(kindId)?.contributions.eligibilityRules ?? [];
  }

  getSettingsSchema(kindId: string) {
    return this.byKind.get(kindId)?.contributions.settingsSchema;
  }

  getProfileSchema(kindId: string) {
    return this.byKind.get(kindId)?.contributions.profileSchema;
  }

  getDiscoveryTaskSlug(kindId: string) {
    return this.byKind.get(kindId)?.contributions.discoveryTaskSlug;
  }
}