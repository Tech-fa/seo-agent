export const TASKS_COLLECTION = 'tasks' as const;
export const TASK_VERSIONS_COLLECTION = 'task_versions' as const;

export const MAX_INSTRUCTIONS_LENGTH = 8_000;

export interface TaskLimits {
  cooldownHours?: number;
  budgetKey?: string;
  actionType?: string;
  requiresData?: string[];
  targets?: string[];
}

export interface TaskRecord {
  id: string;
  kind: string;
  name: string;
  group?: string;
  instructions: string;
  doneLooksLike?: string;
  allowedTools?: string[];
  limits?: TaskLimits;
  enabled: boolean;
  version: number;
  seedVersion: number;
  editedByYou: boolean;
  unavailable?: boolean;
}

export interface TaskVersionRecord {
  id: string;
  taskId: string;
  version: number;
  snapshot: TaskRecord;
}

export const PLATFORM_TASK_TOOL_NAMES = [
  'store.read',
  'profile.read',
  'profile.write',
] as const;