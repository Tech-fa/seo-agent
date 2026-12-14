import type { IApprovalsService } from './approvals.service.interface';
import type { PassContextStore } from '../tools/pass-context.store';
import type { RegisteredTool } from '../tools/tool.types';

export function createApprovalsTools(deps: {
  approvals: IApprovalsService;
  passContext: PassContextStore;
}): RegisteredTool[] {
  return [
    {
      name: 'approvals.request',
      description:
        'Request human approval for a risky action (used by packs for custom action types).',
      readOnly: false,
      inputSchema: {
        type: 'object',
        properties: {
          actionType: { type: 'string' },
          summary: { type: 'string' },
          draft: { type: 'object' },
        },
        required: ['actionType', 'summary', 'draft'],
      },
      handler: async (ctx, input) => {
        const approval = deps.approvals.request({
          workspaceId: ctx.workspaceId,
          instanceId: ctx.instance.id,
          kindId: ctx.instance.kindId,
          actionType: String(input.actionType),
          summary: String(input.summary),
          draft:
            typeof input.draft === 'object' && input.draft != null
              ? (input.draft as Record<string, unknown>)
              : {},
        });
        deps.passContext.markNeedsApproval(ctx.instance.id);
        return { status: 'pending_approval', approvalId: approval.id };
      },
    },
  ];
}