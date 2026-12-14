import type { KindRequires } from '../../lib/kind-requirements';

export interface AgentKindSummary {
  id: string;
  name: string;
  description: string;
  version: string;
  enabled: boolean;
  problems: string[];
  requires: KindRequires;
  settingsSchema?: Record<string, unknown>;
  source: 'code' | 'data';
}

export interface ApiErrorBody {
  code?: string;
  message?: string;
}