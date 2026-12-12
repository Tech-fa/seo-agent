import { Injectable } from '@nestjs/common';
import type { TaskRecord } from '../tasks/task.types';
import type { IChangesService } from './changes.service.interface';

@Injectable()
export class ChangesService implements IChangesService {
  readonly moduleId = 'changes' as const;

  private readonly lockedTaskIds = new Set<string>();

  /** @internal tests mark targets locked */
  lockTaskForTests(taskId: string): void {
    this.lockedTaskIds.add(taskId);
  }

  isTargetLockedForTask(_workspaceId: string, task: TaskRecord): boolean {
    return this.lockedTaskIds.has(task.id);
  }

  async summarizeOpenChanges(_workspaceId: string): Promise<string> {
    return 'No open changes tracked yet.';
  }
}
