import type { IApprovalsService } from '../../src/core/approvals/approvals.service.interface';
import type { IMailService } from '../../src/core/mail/mail.service.interface';

export function createMailServiceStub(): IMailService {
  return {
    moduleId: 'mail',
    send: async () => ({ messageId: 'stub' }),
    checkOutboundDraft: () => undefined,
    sendOutboundDraft: async () => ({ messageId: 'stub' }),
    sendHumanAlert: async () => null,
    sendTestAlert: async () => ({ messageId: 'stub' }),
  };
}

export function createApprovalsServiceStub(): IApprovalsService {
  return {
    moduleId: 'approvals',
    resolveApprovalMode: () => 'auto',
    request: () => {
      throw new Error('approvals stub');
    },
    approve: async () => {
      throw new Error('approvals stub');
    },
    reject: () => {
      throw new Error('approvals stub');
    },
    decideMaybeSent: () => {
      throw new Error('approvals stub');
    },
    listPending: () => [],
    get: () => null,
    executeApprovedForInstance: async () => [],
    listRecentFeedback: () => [],
    summarizeFeedbackForPrompt: () => 'No approval feedback.',
    expireStale: () => 0,
  };
}