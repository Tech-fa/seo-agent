import type { OutboundMailDraft } from '../mail/mail.service.interface';
import type { ApprovalRecord } from './approval.types';

export interface RequestApprovalInput {
  workspaceId: string;
  instanceId: string;
  kindId: string;
  actionType: string;
  summary: string;
  draft: OutboundMailDraft | Record<string, unknown>;
}

/** Public contract for the `approvals` core module. */
export interface IApprovalsService {
  readonly moduleId: 'approvals';

  resolveApprovalMode(instanceId: string, actionType: string): 'auto' | 'approve';

  request(input: RequestApprovalInput): ApprovalRecord;

  approve(id: string, draftPatch?: Partial<OutboundMailDraft>): Promise<ApprovalRecord>;

  reject(id: string, note: string): ApprovalRecord;

  listPending(): ApprovalRecord[];

  get(id: string): ApprovalRecord | null;

  executeApprovedForInstance(instanceId: string): Promise<ApprovalRecord[]>;
}