export type HeadlineTrend = 'up' | 'down' | 'flat';

export interface InstanceHeadline {
  label: string;
  value: string;
  trend: HeadlineTrend;
}

export interface InstanceOverviewCard {
  id: string;
  workspaceId: string;
  kindId: string;
  state: {
    status: string;
    reason?: string;
    detail?: string;
    taskId?: string;
    pausedBy?: string;
  };
  lastPassEndedAt?: string;
  nextPassAt: string | null;
  lastPass?: {
    endedAt?: string;
    outcome?: string;
    taskId?: string;
    reason?: string;
  };
  pendingApprovals: number;
  openChanges: number;
  headline: InstanceHeadline | null;
}

export interface WorkspaceOverviewGroup {
  id: string;
  name: string;
  state: string;
  instances: InstanceOverviewCard[];
}

export interface HomeOverviewResponse {
  workspaces: WorkspaceOverviewGroup[];
}