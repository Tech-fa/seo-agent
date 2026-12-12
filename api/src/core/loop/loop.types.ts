import type { TaskRecord } from '../tasks/task.types';

export const LOOP_TICK_MS = 30_000;
export const SUMMARY_CHAR_BUDGET = 12_000;
export const MIN_SUMMARY_PROVIDER_CHARS = 200;

export const RUN_OUTCOMES = [
  'done',
  'waiting',
  'needs_approval',
  'no_op',
  'failed',
  'cancelled',
] as const;

export type RunOutcome = (typeof RUN_OUTCOMES)[number];

export const PLATFORM_CONFIG_COLLECTION = 'platform_config' as const;
export const PLATFORM_CONFIG_ID = 'global' as const;

export interface PlatformLoopConfig {
  maxConcurrentPasses: number;
  passTimeoutMinutes: number;
}

export const DEFAULT_PLATFORM_LOOP_CONFIG: PlatformLoopConfig = {
  maxConcurrentPasses: 1,
  passTimeoutMinutes: 30,
};

export interface InstanceLoopMeta {
  lastPassEndedAt?: string;
  pendingDiscovery?: boolean;
  passIntervalMinutes?: number;
}

export interface RunDocumentFields {
  taskId?: string;
  reason?: string;
  startedAt?: string;
  endedAt?: string;
  failureReason?: string;
  outcome?: RunOutcome | string;
  summary?: string;
  changes?: string[];
  commits?: string[];
}

export type EligibilityReasonCode =
  | 'disabled'
  | 'tools_unavailable'
  | 'cooldown'
  | 'budget_exceeded'
  | 'target_locked'
  | 'missing_data'
  | 'pack_rule'
  | 'eligible';

export interface TaskEligibilityResult {
  task: TaskRecord;
  eligible: boolean;
  reason: EligibilityReasonCode;
  detail?: string;
}

export interface SummaryProviderEntry {
  id: string;
  title: string;
  summarize: () => Promise<string>;
}