export const INSTANCES_COLLECTION = 'instances' as const;

export type InstanceStatus =
  | 'idle'
  | 'running'
  | 'waiting'
  | 'paused'
  | 'archived';

export type InstancePausedBy = 'workspace' | 'user';

export type InstanceState =
  | { status: 'idle' }
  | { status: 'running'; taskId: string }
  | { status: 'waiting'; reason: string; detail?: string }
  | { status: 'paused'; pausedBy?: InstancePausedBy }
  | { status: 'archived' };

export interface ProfileField {
  value: unknown;
  manual?: boolean;
  suggestion?: unknown;
}

export type InstanceProfile = Record<string, ProfileField>;

export interface BudgetPeriodCounter {
  periodKey: string;
  count: number;
}

export type InstanceBudgetCounters = Record<
  string,
  { day?: BudgetPeriodCounter; week?: BudgetPeriodCounter }
>;

export interface InstanceRecord {
  id: string;
  workspaceId: string;
  kindId: string;
  settings: Record<string, unknown>;
  state: InstanceState;
  profile: InstanceProfile;
  budgetCounters: InstanceBudgetCounters;
  createdAt: string;
  updatedAt: string;
}