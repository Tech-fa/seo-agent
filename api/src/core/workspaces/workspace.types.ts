export const WORKSPACES_COLLECTION = 'workspaces' as const;

export type WorkspaceState = 'active' | 'paused' | 'archived';

export interface WorkspaceWriteLock {
  holderRunId: string;
  heartbeatAt: string;
}

export interface WorkspaceBody {
  path: string;
  realPath: string;
  state: WorkspaceState;
  git: boolean;
  gitOrigin: string | null;
  gitBranch: string | null;
  name: string;
  publishBranch: string;
  buildCommand: string;
  writeLock: WorkspaceWriteLock | null;
}

export type WorkspaceRecord = WorkspaceBody & {
  id: string;
  createdAt: string;
  updatedAt: string;
};