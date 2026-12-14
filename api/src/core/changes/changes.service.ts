import { Injectable } from '@nestjs/common';
import type { WorkspaceGuardSettings } from '../git/guard/guard-settings';
import type { TaskRecord } from '../tasks/task.types';
import type {
  CommittedChangeInput,
  GuardRefusalRecord,
  IChangesService,
  StoredChangeRecord,
} from './changes.service.interface';

@Injectable()
export class ChangesService implements IChangesService {
  readonly moduleId = 'changes' as const;

  private readonly lockedTaskIds = new Set<string>();
  private readonly guardRefusals: GuardRefusalRecord[] = [];
  private readonly changes: StoredChangeRecord[] = [];
  private readonly guardSettingsByWorkspace = new Map<
    string,
    WorkspaceGuardSettings
  >();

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

  async onCommittedChange(
    input: CommittedChangeInput,
  ): Promise<StoredChangeRecord> {
    const record: StoredChangeRecord = {
      ...input,
      recordedAt: new Date().toISOString(),
    };
    this.changes.push(record);
    return record;
  }

  recordGuardRefusal(input: Omit<GuardRefusalRecord, 'recordedAt'>): void {
    this.guardRefusals.push({
      ...input,
      recordedAt: new Date().toISOString(),
    });
  }

  getWorkspaceGuardSettings(
    workspaceId: string,
  ): WorkspaceGuardSettings | undefined {
    return this.guardSettingsByWorkspace.get(workspaceId);
  }

  setWorkspaceGuardSettings(
    workspaceId: string,
    settings: WorkspaceGuardSettings,
  ): void {
    this.guardSettingsByWorkspace.set(workspaceId, settings);
  }

  listGuardRefusals(workspaceId: string): GuardRefusalRecord[] {
    return this.guardRefusals.filter((r) => r.workspaceId === workspaceId);
  }

  listChanges(workspaceId: string): StoredChangeRecord[] {
    return this.changes.filter((c) => c.workspaceId === workspaceId);
  }

  getChangeByCommit(
    workspaceId: string,
    commitSha: string,
  ): StoredChangeRecord | null {
    return (
      this.changes.find(
        (c) => c.workspaceId === workspaceId && c.commitSha === commitSha,
      ) ?? null
    );
  }
}