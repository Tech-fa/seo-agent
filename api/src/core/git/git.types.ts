import type { PackProposedClaim, PackReviewedClaim } from '../sdk/pack-types';

export type GitWaitingReason =
  | 'wrong_branch'
  | 'dirty_tree'
  | 'not_fast_forward'
  | 'push_rejected'
  | 'revert_conflict';

export interface PreflightInput {
  workspacePath: string;
  publishBranch: string;
  originUrl?: string | null;
}

export interface PreflightResult {
  ok: true;
}

export interface PreflightWaiting {
  ok: false;
  waiting: GitWaitingReason;
  detail?: string;
}

export type PreflightOutcome = PreflightResult | PreflightWaiting;

export type DiffChangeType = 'added' | 'modified' | 'deleted' | 'renamed';

export interface DiffEntry {
  path: string;
  previousPath?: string;
  change: DiffChangeType;
}

export interface CollectedDiff {
  entries: DiffEntry[];
  unifiedDiff: string;
  /** Why `unifiedDiff` does not show the whole change, or null when it does. */
  diffProblem: string | null;
}

export interface GuardRefusal {
  ruleId: string;
  message: string;
}

export interface ProposeInput {
  workspacePath: string;
  publishBranch: string;
  buildCommand: string;
  originUrl?: string | null;
  kindId: string;
  taskId: string;
  instanceId: string;
  workspaceId: string;
  summary: string;
  changeKind: string;
  targets: string[];
  /** When set, commit on agent/draft-<id> and do not push. */
  draftApprovalId?: string;
  /** Revert flow: skip deletion limits and allow revert commits. */
  isRevert?: boolean;
  /** Factual claims in the change, each with the evidence the agent has for it. */
  claims?: PackProposedClaim[];
  /** Active pass run id — pack guard may read tool evidence from the run. */
  runId?: string;
}

export type ProposeOutcome =
  | {
      ok: true;
      changeId: string;
      commitSha: string;
      pushed: boolean;
      draftBranch?: string;
      /** Approval id behind the draft branch; set by the caller, or because the claims were reviewed. */
      draftApprovalId?: string;
      /** Set when the pack checked the claims of this change. */
      claims?: PackReviewedClaim[];
    }
  | {
      ok: false;
      waiting?: GitWaitingReason;
      refusal?: GuardRefusal;
      detail?: string;
    };

export interface RevertInput {
  workspacePath: string;
  publishBranch: string;
  buildCommand: string;
  originUrl?: string | null;
  kindId: string;
  instanceId: string;
  workspaceId: string;
  changeId: string;
  commitSha: string;
}

export type RevertOutcome =
  | { ok: true; revertCommitSha: string; pushed: boolean }
  | { ok: false; waiting: GitWaitingReason; detail?: string };