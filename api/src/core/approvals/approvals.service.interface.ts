import type { OutboundMailDraft } from '../mail/mail.service.interface';
import type { ApprovalDraft, ApprovalRecord } from './approval.types';

export interface RequestApprovalInput {
  id?: string;
  workspaceId: string;
  instanceId: string;
  kindId: string;
  actionType: string;
  summary: string;
  draft: ApprovalDraft;
}

/** Public contract for the `approvals` core module. */
export interface IApprovalsService {
  readonly moduleId: 'approvals';

  resolveApprovalMode(instanceId: string, actionType: string): 'auto' | 'approve';

  request(input: RequestApprovalInput): ApprovalRecord;

  approve(id: string, draftPatch?: Partial<OutboundMailDraft>): Promise<ApprovalRecord>;

  reject(id: string, note: string): Promise<ApprovalRecord>;

  listPending(): ApprovalRecord[];

  listRecentFeedback(instanceId: string): ApprovalRecord[];

  summarizeFeedbackForPrompt(instanceId: string): string;

  get(id: string): ApprovalRecord | null;

  executeApprovedForInstance(instanceId: string): Promise<ApprovalRecord[]>;

  expireStale(): number;
}