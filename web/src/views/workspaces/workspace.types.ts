export type WorkspaceState = 'active' | 'paused' | 'archived';

export interface WorkspaceSummary {
  id: string;
  path: string;
  state: WorkspaceState;
  git: boolean;
  gitOrigin: string | null;
  gitBranch: string | null;
  name: string;
  publishBranch: string;
  buildCommand: string;
  createdAt: string;
  updatedAt: string;
}

export interface ApiErrorBody {
  code?: string;
  message?: string;
}