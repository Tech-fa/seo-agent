import type { TaskRecord } from '../tasks/task.types';

/** Public contract for the `changes` core module. */
export interface IChangesService {
  readonly moduleId: 'changes';

  /** WI-3018 hook: true when an open change locks this task's targets. */
  isTargetLockedForTask(workspaceId: string, task: TaskRecord): boolean;

  summarizeOpenChanges(workspaceId: string): Promise<string>;
}
