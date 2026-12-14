import type { InstanceRecord, InstanceState } from './instance.types';

export interface CreateInstanceInput {
  workspaceId: string;
  kindId: string;
  settings?: Record<string, unknown>;
}

export interface PatchInstanceSettingsInput {
  settings: Record<string, unknown>;
}

export interface PatchInstanceProfileInput {
  profile: Record<string, unknown>;
}

/** Public contract for the `instances` core module. */
export interface IInstancesService {
  readonly moduleId: 'instances';

  list(workspaceId?: string): InstanceRecord[];
  get(id: string): InstanceRecord | null;

  create(input: CreateInstanceInput): InstanceRecord;
  patchSettings(id: string, input: PatchInstanceSettingsInput): InstanceRecord;
  patchProfile(id: string, input: PatchInstanceProfileInput): InstanceRecord;

  transitionState(id: string, state: InstanceState): InstanceRecord;

  /** Clear a waiting episode (manual resume or auto-detected clearance). */
  resumeFromWait(id: string, via?: string): InstanceRecord;

  writeDiscoveryProfile(id: string, profile: Record<string, unknown>): InstanceRecord;

  incrementBudget(
    instanceId: string,
    budgetKey: string,
    period: 'day' | 'week',
  ): InstanceRecord;

  budgetLeft(
    instanceId: string,
    budgetKey: string,
    period: 'day' | 'week',
    limit: number,
  ): number;

  /** Pause every instance on this workspace when the workspace is paused. */
  pauseInstancesForWorkspace(workspaceId: string): void;

  /** Resume instances that were paused only because the workspace was paused. */
  resumeInstancesForWorkspace(workspaceId: string): void;

  /** Archive instances and close their sessions when the workspace is archived. */
  archiveInstancesForWorkspace(workspaceId: string): void;
}