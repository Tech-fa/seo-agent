import type { PackChangeVerdict } from '../sdk/pack-types';

export const CHANGES_COLLECTION = 'changes' as const;

export type ChangeState =
  | 'draft'
  | 'pending_live'
  | 'observing'
  | 'verdict_pending'
  | 'complete'
  | 'stuck'
  | 'revert_pending';

export interface ChangeWindow {
  startAt: string;
  endAt: string;
}

export interface ChangeEvidence {
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  summary?: string;
  [key: string]: unknown;
}

export interface ChangeRecord {
  id: string;
  workspaceId: string;
  instanceId: string;
  kindId: string;
  changeKind: string;
  files: string[];
  targets: string[];
  commitSha: string;
  message: string;
  draftBranch?: string;
  pushed: boolean;
  state: ChangeState;
  baseline?: Record<string, unknown>;
  liveAt?: string;
  window?: ChangeWindow;
  verdict?: PackChangeVerdict;
  /** When the evaluator gave the verdict; not set for changes kept because they have no evaluator. */
  verdictAt?: string;
  evidence?: ChangeEvidence;
  evidenceViewId?: string;
  nextLiveCheckAt?: string;
  liveChecksStartedAt?: string;
  stuckReason?: string;
  revertApprovalId?: string;
  recordedAt: string;
  createdAt?: string;
  updatedAt?: string;
}

export const TERMINAL_CHANGE_STATES: ChangeState[] = ['complete'];

export function changeLocksTargets(state: ChangeState, pushed: boolean): boolean {
  if (!pushed || state === 'draft') {
    return false;
  }
  return state !== 'complete';
}