export interface ProfileFieldSummary {
  value: unknown;
  manual?: boolean;
  suggestion?: unknown;
}

export interface InstanceSummary {
  id: string;
  workspaceId: string;
  kindId: string;
  settings: Record<string, unknown>;
  state: { status: string; reason?: string; detail?: string; taskId?: string };
  profile?: Record<string, ProfileFieldSummary>;
  createdAt: string;
  updatedAt: string;
}