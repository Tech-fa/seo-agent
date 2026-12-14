import type { OutboundMailDraft } from '../mail/mail.service.interface';

export const APPROVALS_COLLECTION = 'approvals' as const;

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'executed';

export interface ApprovalRecord {
  id: string;
  workspaceId: string;
  instanceId: string;
  actionType: string;
  summary: string;
  draft: OutboundMailDraft | Record<string, unknown>;
  status: ApprovalStatus;
  messageId?: string;
  rejectionNote?: string;
  createdAt: string;
  updatedAt: string;
}