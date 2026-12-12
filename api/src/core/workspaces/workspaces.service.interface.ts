import type { AcquireResult } from './write-lock';
import type { WorkspaceRecord } from './workspace.types';

export interface CreateWorkspaceInput {
  path: string;
}

export interface UpdateWorkspaceSettingsInput {
  name?: string;
  publishBranch?: string;
  buildCommand?: string;
}

/** Public contract for the `workspaces` core module. */
export interface IWorkspacesService {
  readonly moduleId: 'workspaces';

  list(): WorkspaceRecord[];
  get(id: string): WorkspaceRecord | null;

  create(input: CreateWorkspaceInput): WorkspaceRecord;
  updateSettings(
    id: string,
    input: UpdateWorkspaceSettingsInput,
  ): WorkspaceRecord;

  pause(id: string): WorkspaceRecord;
  resume(id: string): WorkspaceRecord;
  archive(id: string): WorkspaceRecord;

  acquireWriteLock(workspaceId: string, holderRunId: string): AcquireResult;
  releaseWriteLock(workspaceId: string, holderRunId: string): void;
  heartbeatWriteLock(workspaceId: string, holderRunId: string): void;

  /** True when the workspace is a git work tree with an origin (pack preflight). */
  meetsGitRequirement(id: string, requiresGit: boolean): boolean;
}