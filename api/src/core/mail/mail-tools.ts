import type { IApprovalsService } from '../approvals/approvals.service.interface';
import { MAIL_SEND_ACTION_TYPE } from '../approvals/platform-action-types';
import type { PassContextStore } from '../tools/pass-context.store';
import type { RegisteredTool } from '../tools/tool.types';
import type { ContactKind } from './contact.types';
import type { IMailService, OutboundMailDraft } from './mail.service.interface';

export function createMailTools(deps: {
  mail: IMailService;
  approvals: IApprovalsService;
  passContext: PassContextStore;
}): RegisteredTool[] {
  return [
    {
      name: 'mail.send',
      description:
        'Send email to someone outside your account. Uses the contact ledger and approvals.',
      readOnly: false,
      inputSchema: {
        type: 'object',
        properties: {
          to: { type: 'string' },
          subject: { type: 'string' },
          body: { type: 'string' },
          contactKind: { type: 'string', enum: ['first', 'follow_up'] },
          summary: { type: 'string' },
        },
        required: ['to', 'subject', 'body', 'contactKind'],
      },
      handler: async (ctx, input) => {
        const draft: OutboundMailDraft = {
          to: String(input.to),
          subject: String(input.subject),
          body: String(input.body),
          contactKind: String(input.contactKind) as ContactKind,
        };
        const summary =
          typeof input.summary === 'string'
            ? input.summary
            : `Email to ${draft.to}`;
        const mode = deps.approvals.resolveApprovalMode(
          ctx.instance.id,
          MAIL_SEND_ACTION_TYPE,
        );
        if (mode === 'approve') {
          const approval = deps.approvals.request({
            workspaceId: ctx.workspaceId,
            instanceId: ctx.instance.id,
            kindId: ctx.instance.kindId,
            actionType: MAIL_SEND_ACTION_TYPE,
            summary,
            draft,
          });
          deps.passContext.markNeedsApproval(ctx.instance.id);
          return {
            status: 'pending_approval',
            approvalId: approval.id,
          };
        }
        const { messageId } = await deps.mail.sendOutboundDraft({
          workspaceId: ctx.workspaceId,
          instanceId: ctx.instance.id,
          kindId: ctx.instance.kindId,
          draft,
        });
        return { status: 'sent', messageId };
      },
    },
  ];
}