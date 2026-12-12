import { namespaceCollection } from '../agents/namespacing';
import type { PackEligibilityRule } from '../sdk/pack-types';
import type { IStoreService } from '../store/store.service.interface';
import type { TaskRecord } from '../tasks/task.types';
import { taskIsUnavailable } from '../tasks/task.tools';
import { RUNS_COLLECTION } from '../tools/builtin-tools';
import type { RunDocumentFields } from './loop.types';
import type {
  EligibilityReasonCode,
  TaskEligibilityResult,
} from './loop.types';

export interface EligibilityDeps {
  store: IStoreService;
  instanceId: string;
  workspaceId: string;
  knownTools: Set<string>;
  budgetLimit: (budgetKey: string) => { period: 'day' | 'week'; limit: number } | null;
  budgetLeft: (
    budgetKey: string,
    period: 'day' | 'week',
    limit: number,
  ) => number;
  isTargetLocked: (task: TaskRecord) => boolean;
  packRules: PackEligibilityRule[];
  now?: Date;
}

export function evaluateTaskEligibility(
  task: TaskRecord,
  deps: EligibilityDeps,
): TaskEligibilityResult {
  if (!task.enabled) {
    return { task, eligible: false, reason: 'disabled' };
  }
  if (taskIsUnavailable(task, deps.knownTools)) {
    return { task, eligible: false, reason: 'tools_unavailable' };
  }

  const lastRun = findLastRunForTask(deps.store, task.id, deps.instanceId);
  const cooldownHours = task.limits?.cooldownHours;
  if (cooldownHours && lastRun?.endedAt) {
    const ended = Date.parse(lastRun.endedAt);
    const now = (deps.now ?? new Date()).getTime();
    if (now - ended < cooldownHours * 3_600_000) {
      return { task, eligible: false, reason: 'cooldown' };
    }
  }

  const budgetKey = task.limits?.budgetKey;
  if (budgetKey) {
    const def = deps.budgetLimit(budgetKey);
    if (def) {
      const left = deps.budgetLeft(budgetKey, def.period, def.limit);
      if (left <= 0) {
        return { task, eligible: false, reason: 'budget_exceeded' };
      }
    }
  }

  if (deps.isTargetLocked(task)) {
    return { task, eligible: false, reason: 'target_locked' };
  }

  const requiresData = task.limits?.requiresData ?? [];
  for (const localCollection of requiresData) {
    const collection = namespaceCollection(task.kind, localCollection);
    const count = deps.store.count(collection, {
      instanceId: deps.instanceId,
    });
    if (count < 1) {
      return {
        task,
        eligible: false,
        reason: 'missing_data',
        detail: localCollection,
      };
    }
  }

  for (const rule of deps.packRules) {
    const ok = rule.check({
      store: deps.store,
      workspaceId: deps.workspaceId,
      instanceId: deps.instanceId,
      taskId: task.id,
    });
    if (!ok) {
      return {
        task,
        eligible: false,
        reason: 'pack_rule',
        detail: rule.id,
      };
    }
  }

  return { task, eligible: true, reason: 'eligible' as EligibilityReasonCode };
}

export function findLastRunForTask(
  store: IStoreService,
  taskId: string,
  instanceId?: string,
): (RunDocumentFields & { id: string }) | null {
  const filters = [
    { path: 'taskId', op: 'eq' as const, value: taskId },
    ...(instanceId
      ? [{ path: 'instanceId', op: 'eq' as const, value: instanceId }]
      : []),
  ];
  const docs = store.find(RUNS_COLLECTION, {
    filters,
    sort: [{ path: 'endedAt', direction: 'desc' }],
    limit: 1,
  });
  const doc = docs[0];
  if (!doc) {
    return null;
  }
  return {
    id: doc.id,
    ...(doc as RunDocumentFields),
  };
}

export function evaluateEligibility(
  tasks: TaskRecord[],
  deps: EligibilityDeps,
): TaskEligibilityResult[] {
  return tasks.map((task) => evaluateTaskEligibility(task, deps));
}