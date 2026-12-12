import type { InstanceRecord } from '../instances/instance.types';
import type { WorkspaceRecord } from '../workspaces/workspace.types';
import { passIntervalMs } from './loop-settings';
import type { InstanceLoopMeta } from './loop.types';

export interface SchedulerCandidate {
  instance: InstanceRecord;
  workspace: WorkspaceRecord;
  loop: InstanceLoopMeta;
}

export interface SchedulerDeps {
  listInstances: () => InstanceRecord[];
  getWorkspace: (id: string) => WorkspaceRecord | null;
  getLoopMeta: (instanceId: string) => InstanceLoopMeta;
  isKindEnabled: (kindId: string) => boolean;
  isWriteLockFree: (workspaceId: string) => boolean;
  hasWorkspaceActivePass: (workspaceId: string) => boolean;
  activePassCount: () => number;
  maxConcurrentPasses: number;
  nowMs: () => number;
}

export function listSchedulerCandidates(
  deps: SchedulerDeps,
): SchedulerCandidate[] {
  const now = deps.nowMs();
  const out: SchedulerCandidate[] = [];

  for (const instance of deps.listInstances()) {
    if (instance.state.status !== 'idle') {
      continue;
    }
    if (!deps.isKindEnabled(instance.kindId)) {
      continue;
    }
    const workspace = deps.getWorkspace(instance.workspaceId);
    if (!workspace || workspace.state !== 'active') {
      continue;
    }
    if (!deps.isWriteLockFree(workspace.id)) {
      continue;
    }
    if (deps.hasWorkspaceActivePass(workspace.id)) {
      continue;
    }

    const loop = deps.getLoopMeta(instance.id);
    const lastEnded = loop.lastPassEndedAt
      ? Date.parse(loop.lastPassEndedAt)
      : 0;
    const interval = passIntervalMs(loop);
    if (lastEnded > 0 && now - lastEnded < interval) {
      continue;
    }

    out.push({ instance, workspace, loop });
  }

  out.sort((a, b) => {
    const aLast = a.loop.lastPassEndedAt
      ? Date.parse(a.loop.lastPassEndedAt)
      : 0;
    const bLast = b.loop.lastPassEndedAt
      ? Date.parse(b.loop.lastPassEndedAt)
      : 0;
    return aLast - bLast;
  });

  return out;
}

export function pickInstancesToStart(
  deps: SchedulerDeps,
): SchedulerCandidate[] {
  const slots = Math.max(
    0,
    deps.maxConcurrentPasses - deps.activePassCount(),
  );
  if (slots === 0) {
    return [];
  }

  const candidates = listSchedulerCandidates(deps);
  const chosen: SchedulerCandidate[] = [];
  const usedWorkspaces = new Set<string>();

  for (const candidate of candidates) {
    if (chosen.length >= slots) {
      break;
    }
    if (usedWorkspaces.has(candidate.workspace.id)) {
      continue;
    }
    usedWorkspaces.add(candidate.workspace.id);
    chosen.push(candidate);
  }

  return chosen;
}