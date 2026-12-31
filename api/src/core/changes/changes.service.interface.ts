import type { TaskRecord } from '../tasks/task.types';
import type { WorkspaceGuardSettings } from '../git/guard/guard-settings';

/** Input from GitService after a successful commit (WI-3018 hook). */
export interface CommittedChangeInput {
  changeId: string;
  instanceId: string;
  workspaceId: string;
  kindId: string;
  changeKind: string;
  files: string[];
  targets: string[];
  commitSha: string;
  message: string;
  draftBranch?: string;
  /** False for draft-branch commits; default true when draftBranch unset. */
  pushed?: boolean;
}

export interface GuardRefusalRecord {
  workspaceId: string;
  instanceId: string;
  ruleId: string;
  message: string;
  recordedAt: string;
}

export interface StoredChangeRecord extends CommittedChangeInput {
  recordedAt: string;
  state?: string;
  verdict?: string;
  verdictAt?: string;
  baseline?: Record<string, unknown>;
  evidence?: Record<string, unknown>;
  evidenceViewId?: string;
}

/** Public contract for the `changes` core module. */
export interface IChangesService {
  readonly moduleId: 'changes';

  /** WI-3018 hook: true when an open change locks this task's targets. */
  isTargetLockedForTask(workspaceId: string, task: TaskRecord): boolean;

  summarizeOpenChanges(workspaceId: string): Promise<string>;

  onCommittedChange(input: CommittedChangeInput): Promise<StoredChangeRecord>;

  recordGuardRefusal(input: Omit<GuardRefusalRecord, 'recordedAt'>): void;

  getWorkspaceGuardSettings(workspaceId: string): WorkspaceGuardSettings | undefined;

  setWorkspaceGuardSettings(
    workspaceId: string,
    settings: WorkspaceGuardSettings,
  ): void;

  /** @internal tests */
  listGuardRefusals(workspaceId: string): GuardRefusalRecord[];
  listChanges(workspaceId: string): StoredChangeRecord[];
  getChangeByCommit(workspaceId: string, commitSha: string): StoredChangeRecord | null;
}