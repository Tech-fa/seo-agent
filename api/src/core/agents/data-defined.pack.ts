import type { PackEvaluator } from '../sdk/pack-types';
import {
  namespaceActionTypeId,
  namespaceBudgetKey,
  namespaceEvaluatorChangeKind,
} from './namespacing';
import type { DataDefinedKindRecord } from './data-defined.types';
import type {
  RegisteredAgentPack,
  RegisteredPackContributions,
  RegisteredPackState,
} from './registered-pack';

const DEFAULT_CHANGE_KIND = 'change';

function defaultEvaluator(kindId: string): PackEvaluator & {
  namespacedChangeKind: string;
} {
  const changeKind = DEFAULT_CHANGE_KIND;
  return {
    changeKind,
    namespacedChangeKind: namespaceEvaluatorChangeKind(kindId, changeKind),
    baseline: async () => ({}),
    isLive: async () => true,
    window: async () => {
      const now = new Date().toISOString();
      return { startAt: now, endAt: now };
    },
    verdict: async () => 'keep',
  };
}

export function dataDefinedToRegisteredPack(
  record: DataDefinedKindRecord,
): RegisteredAgentPack {
  const kindId = record.kindId;

  const actionTypes = (record.actionTypes ?? []).map((action) => ({
    ...action,
    namespacedId: namespaceActionTypeId(kindId, action.id),
    namespacedBudgetKey: action.budgetKey
      ? namespaceBudgetKey(kindId, action.budgetKey)
      : undefined,
  }));

  const budgets = (record.budgets ?? []).map((budget) => ({
    ...budget,
    namespacedKey: namespaceBudgetKey(kindId, budget.key),
  }));

  const contributions: RegisteredPackContributions = {
    settingsSchema: record.settingsSchema ?? {
      type: 'object',
      properties: {},
    },
    seedTasks: [],
    tools: [],
    summaryProviders: [],
    guardRules: [],
    actionTypes,
    actionExecutors: [],
    budgets,
    evaluators: [defaultEvaluator(kindId)],
    seedViews: [],
    viewableCollections: [],
    jobs: [],
    eligibilityRules: [],
  };

  const state: RegisteredPackState = {
    kindId,
    source: 'data',
    enabled: record.enabled,
    version: record.version,
    problems: record.problems,
  };

  return {
    manifest: {
      id: kindId,
      name: record.name,
      version: record.version,
      description: record.description,
      rolePrompt: record.rolePrompt,
      requires: record.requires ?? {},
    },
    state,
    contributions,
  };
}