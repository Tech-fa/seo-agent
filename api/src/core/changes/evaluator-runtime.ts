import type { AgentsService } from '../agents/agents.service';
import { namespaceActionTypeId } from '../agents/namespacing';
import { CHANGE_REVERT_ACTION_TYPE } from '../approvals/platform-action-types';
import type {
  PackChangeContext,
  PackChangeSnapshot,
  PackChangeVerdictOutcome,
  PackEvaluator,
} from '../sdk/evaluator';
import type { ChangeEvidence, ChangeRecord } from './change.types';

const DEFAULT_LIVE_INTERVAL_MINUTES = 15;
const DEFAULT_LIVE_TIMEOUT_HOURS = 48;
export const DEFAULT_REVERT_ACTION_LOCAL_ID = 'change.revert';

export function defaultPlatformEvaluator(
  kindId: string,
  changeKind = 'change',
): PackEvaluator & { namespacedChangeKind: string } {
  const namespacedChangeKind = `${kindId}.${changeKind}`;
  return {
    changeKind,
    namespacedChangeKind,
    baseline: async () => ({}),
    isLive: async () => true,
    window: async () => {
      const now = new Date().toISOString();
      return { startAt: now, endAt: now };
    },
    verdict: async () => 'keep',
    liveCheckIntervalMinutes: DEFAULT_LIVE_INTERVAL_MINUTES,
    liveTimeoutHours: DEFAULT_LIVE_TIMEOUT_HOURS,
  };
}

export function resolveEvaluator(
  agents: AgentsService,
  kindId: string,
  changeKind: string,
): {
  evaluator: PackEvaluator & { namespacedChangeKind: string };
  fromPack: boolean;
} {
  const evaluators = agents.getEvaluators(kindId);
  const match =
    evaluators.find((e) => e.namespacedChangeKind === changeKind) ??
    evaluators.find((e) => e.changeKind === changeKind);
  if (match) {
    return { evaluator: match, fromPack: true };
  }
  const fallback = defaultPlatformEvaluator(kindId);
  return { evaluator: fallback, fromPack: false };
}

export function revertActionTypeForEvaluator(
  kindId: string,
  evaluator: PackEvaluator,
): string {
  const local = evaluator.revertActionTypeId ?? DEFAULT_REVERT_ACTION_LOCAL_ID;
  if (local === DEFAULT_REVERT_ACTION_LOCAL_ID || local === CHANGE_REVERT_ACTION_TYPE) {
    return CHANGE_REVERT_ACTION_TYPE;
  }
  if (local.includes('.')) {
    return local;
  }
  return namespaceActionTypeId(kindId, local);
}

export function changeToSnapshot(record: ChangeRecord): PackChangeSnapshot {
  return {
    changeId: record.id,
    workspaceId: record.workspaceId,
    instanceId: record.instanceId,
    kindId: record.kindId,
    changeKind: record.changeKind,
    files: record.files,
    targets: record.targets,
    commitSha: record.commitSha,
    message: record.message,
    baseline: record.baseline,
    liveAt: record.liveAt,
    window: record.window,
    pushed: record.pushed,
  };
}

export function buildEvaluatorContext(
  store: PackChangeContext['store'],
  record: ChangeRecord,
): PackChangeContext {
  return {
    store,
    workspaceId: record.workspaceId,
    instanceId: record.instanceId,
    changeId: record.id,
    change: changeToSnapshot(record),
  };
}

export function normalizeVerdictOutcome(
  outcome: PackChangeVerdictOutcome,
): { verdict: ChangeRecord['verdict']; evidence?: ChangeEvidence } {
  if (typeof outcome === 'string') {
    return { verdict: outcome };
  }
  return {
    verdict: outcome.verdict,
    evidence: outcome.evidence,
  };
}

export function liveCheckIntervalMs(evaluator: PackEvaluator): number {
  return (
    (evaluator.liveCheckIntervalMinutes ?? DEFAULT_LIVE_INTERVAL_MINUTES) *
    60_000
  );
}

export function liveTimeoutMs(evaluator: PackEvaluator): number {
  return (
    (evaluator.liveTimeoutHours ?? DEFAULT_LIVE_TIMEOUT_HOURS) * 3_600_000
  );
}