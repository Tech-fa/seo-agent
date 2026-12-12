export interface TaskLimits {
  cooldownHours?: number;
  budgetKey?: string;
  actionType?: string;
  requiresData?: string[];
}

export interface TaskSummary {
  id: string;
  kind: string;
  name: string;
  group?: string;
  instructions: string;
  doneLooksLike?: string;
  allowedTools?: string[];
  limits?: TaskLimits;
  enabled: boolean;
  version: number;
  unavailable?: boolean;
  kindEnabled: boolean;
}

export interface AgentKindOption {
  id: string;
  name: string;
  enabled: boolean;
}

export interface KindToolOption {
  name: string;
  description: string;
  readOnly: boolean;
}

export interface ApiErrorBody {
  code?: string;
  message?: string;
}