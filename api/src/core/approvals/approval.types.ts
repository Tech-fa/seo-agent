import type { PackReviewedClaim } from '../sdk/pack-types';
import type { OutboundMailDraft } from '../mail/mail.service.interface';

export const APPROVALS_COLLECTION = 'approvals' as const;

export const APPROVAL_TTL_DAYS = 14;

export type ApprovalStatus =
  | 'pending'
  | 'approved'
  /** An email that may have gone out. It is not sent again until the owner says so. */
  | 'maybe_sent'
  | 'rejected'
  | 'executed'
  | 'failed'
  | 'expired';

/** What the owner still has to decide on. */
export const OWNER_DECISION_STATUSES: ApprovalStatus[] = ['pending', 'maybe_sent'];

export interface ChangeRevertDraft {
  changeId: string;
  commitSha: string;
  workspacePath: string;
  publishBranch: string;
  buildCommand: string;
  originUrl?: string | null;
  kindId: string;
}

export interface RepoChangeDraft {
  workspacePath: string;
  publishBranch: string;
  buildCommand: string;
  originUrl?: string | null;
  kindId: string;
  taskId: string;
  summary: string;
  changeKind: string;
  targets: string[];
  changeId: string;
  commitSha: string;
  draftBranch: string;
  unifiedDiff: string;
  /** Factual claims with their source, when the pack checks them for this change kind. */
  claims?: PackReviewedClaim[];
}

/** What the owner may change on a draft while approving it. */
export type ApprovalDraftPatch = Partial<OutboundMailDraft> & {
  /** Answers to `draft.questions`, in the same order. */
  answers?: string[];
};

export type ApprovalDraft =
  | OutboundMailDraft
  | RepoChangeDraft
  | ChangeRevertDraft
  | Record<string, unknown>;

export interface ApprovalRecord {
  id: string;
  workspaceId: string;
  instanceId: string;
  kindId?: string;
  actionType: string;
  summary: string;
  draft: ApprovalDraft;
  status: ApprovalStatus;
  messageId?: string;
  rejectionNote?: string;
  executionDetail?: string;
  failedGuardRuleId?: string;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}