export interface InstanceSummary {
  id: string;
  workspaceId: string;
  kindId: string;
  settings: Record<string, unknown>;
  state: { status: string; reason?: string; detail?: string; taskId?: string };
  createdAt: string;
  updatedAt: string;
}