import type { PackHeadlineMetric } from '../sdk/pack-types';
import type { InstanceState } from './instance.types';

export interface InstancePassSummary {
  endedAt?: string;
  outcome?: string;
  taskId?: string;
  reason?: string;
}

export interface InstanceOverviewCard {
  id: string;
  workspaceId: string;
  kindId: string;
  state: InstanceState;
  lastPassEndedAt?: string;
  nextPassAt: string | null;
  lastPass?: InstancePassSummary;
  pendingApprovals: number;
  openChanges: number;
  headline: PackHeadlineMetric | null;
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