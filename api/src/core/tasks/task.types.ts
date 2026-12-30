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

/**
 * Platform tools a task may list in allowedTools. A task naming any other
 * non-pack tool is "unavailable" and the loop never picks it, so this must
 * cover every platform tool a task can use (task.tools.spec.ts checks it
 * against the tool factories). task.choose is left out: the loop uses it to
 * pick a task, not to do one.
 */
export const PLATFORM_TASK_TOOL_NAMES = [
  'store.read',
  'profile.read',
  'profile.write',
  'run.report',
  'changes.list',
  'views.write',
  'git.propose',
  'approvals.request',
  'browser.open',
  'browser.read',
  'browser.click',
  'browser.type',
  'browser.screenshot',
  'browser.download',
  'browser.waitFor',
  'mail.send',
] as const;