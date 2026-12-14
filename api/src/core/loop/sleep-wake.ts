import type { IAgentSessionService } from '../agent-session/agent-session.service.interface';
import type { InstanceRecord, InstanceState } from '../instances/instance.types';
import type { IInstancesService } from '../instances/instances.service.interface';
import type { IStoreService } from '../store/store.service.interface';
import { PassContextStore } from '../tools/pass-context.store';
import type { IToolsService } from '../tools/tools.service.interface';
import { RUNS_COLLECTION } from '../tools/builtin-tools';
import { WriteLock, WRITE_LOCK_STALE_MS } from '../workspaces/write-lock';
import { recoverInterruptedPasses } from './loop-recovery';

export const SLEEP_GAP_MS = WRITE_LOCK_STALE_MS;

export function detectSleepWake(
  lastTickAtMs: number | null,
  nowMs: number,
): boolean {
  if (lastTickAtMs === null) {
    return false;
  }
  return nowMs - lastTickAtMs > SLEEP_GAP_MS;
}

export interface SleepWakeInstancesPort {
  get(id: string): InstanceRecord | null;
  list(): InstanceRecord[];
  transitionState(id: string, state: InstanceState): unknown;
}

export interface SleepWakeInterruptDeps {
  store: IStoreService;
  instances: SleepWakeInstancesPort;
  sessions: IAgentSessionService;
  tools: IToolsService;
  passContext: PassContextStore;
  writeLock: WriteLock;
  activePassInstanceIds: Iterable<string>;
  workspacePassRunId: (workspaceId: string) => string | undefined;
  clearWorkspacePass: (workspaceId: string, runId: string) => void;
  removeActivePass: (instanceId: string) => void;
  nowMs: () => number;
  recheckSessions: () => void;
}

export async function interruptPassesOnSleepWake(
  deps: SleepWakeInterruptDeps,
): Promise<void> {
  const nowIso = new Date(deps.nowMs()).toISOString();
  for (const instanceId of [...deps.activePassInstanceIds]) {
    const instance = deps.instances.get(instanceId);
    if (!instance) {
      deps.removeActivePass(instanceId);
      continue;
    }
    await deps.sessions.cancelPrompt(instanceId);
    const runs = deps.store.find(RUNS_COLLECTION, {
      instanceId,
      sort: [{ path: 'startedAt', direction: 'desc' }],
      limit: 1,
    });
    const run = runs[0];
    const runId = run && !run.endedAt ? String(run.id) : null;
    if (runId) {
      deps.store.patch(RUNS_COLLECTION, runId, {
        outcome: 'failed',
        failureReason: 'interrupted',
        endedAt: nowIso,
      });
      deps.writeLock.release(instance.workspaceId, runId);
      if (deps.workspacePassRunId(instance.workspaceId) === runId) {
        deps.clearWorkspacePass(instance.workspaceId, runId);
      }
    }
    deps.passContext.clear(instanceId);
    deps.tools.endTurn(instanceId);
    if (instance.state.status === 'running') {
      deps.instances.transitionState(instanceId, { status: 'idle' });
    }
    deps.removeActivePass(instanceId);
  }
  recoverInterruptedPasses(
    deps.store,
    deps.instances as IInstancesService,
    deps.nowMs(),
  );
  deps.recheckSessions();
}