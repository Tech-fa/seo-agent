import { ulid } from 'ulid';
import type { IApprovalsService } from '../approvals/approvals.service.interface';
import { REPO_CHANGE_ACTION_TYPE } from '../approvals/platform-action-types';
import type { RepoChangeDraft } from '../approvals/approval.types';
import type { IGitService } from '../git/git.service.interface';
import type { PackProposedClaim } from '../sdk/pack-types';
import type { PassContextStore } from './pass-context.store';
import type { RegisteredTool } from './tool.types';

function readClaims(value: unknown): PackProposedClaim[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.flatMap((row: unknown) => {
    const claim = row as { text?: unknown; source?: unknown } | null;
    if (typeof claim?.text !== 'string' || !claim.text.trim()) {
      return [];
    }
    return [
      {
        text: claim.text.trim(),
        ...(typeof claim.source === 'string' ? { source: claim.source } : {}),
      },
    ];
  });
}

export function createGitTools(deps: {
  git: IGitService;
  passContext: PassContextStore;
  approvals: IApprovalsService;
}): RegisteredTool[] {
  return [
    {
      name: 'git.propose',
      description:
        'Propose a repository change: guard, build, commit with Agent-Change trailer, and push. List factual statements in claims, each with the id of the proof behind it; leave source out when there is none.',
      readOnly: false,
      inputSchema: {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          kind: { type: 'string' },
          targets: {
            type: 'array',
            items: { type: 'string' },
          },
          claims: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                text: { type: 'string' },
                source: { type: 'string' },
              },
              required: ['text'],
            },
          },
        },
        required: ['summary', 'kind', 'targets'],
      },
      handler: async (ctx, input) => {
        const pass = deps.passContext.get(ctx.instance.id);
        if (!pass?.workspacePath || !pass.publishBranch) {
          throw new Error('git.propose requires an active pass with a git workspace');
        }
        const summary = String(input.summary ?? '');
        const changeKind = String(input.kind ?? '');
        const targets = Array.isArray(input.targets)
          ? input.targets.map((t) => String(t))
          : [];
        const claims = readClaims(input.claims);
        const mode = deps.approvals.resolveApprovalMode(
          ctx.instance.id,
          REPO_CHANGE_ACTION_TYPE,
        );

        const proposeInput = {
          workspacePath: pass.workspacePath,
          publishBranch: pass.publishBranch,
          buildCommand: pass.buildCommand ?? '',
          originUrl: pass.originUrl,
          kindId: ctx.instance.kindId,
          taskId: pass.taskId ?? 'task',
          instanceId: ctx.instance.id,
          workspaceId: ctx.instance.workspaceId,
          summary,
          changeKind,
          targets,
          claims,
          runId: pass.runId,
        };

        const result = await deps.git.propose({
          ...proposeInput,
          draftApprovalId: mode === 'approve' ? ulid() : undefined,
        });
        if (!result.ok || !result.draftBranch || !result.draftApprovalId) {
          return result;
        }
        const unifiedDiff = await deps.git.diffBetweenRefs(
          pass.workspacePath,
          pass.publishBranch,
          result.draftBranch,
        );
        const draft: RepoChangeDraft = {
          ...proposeInput,
          changeId: result.changeId,
          commitSha: result.commitSha,
          draftBranch: result.draftBranch,
          unifiedDiff,
          claims: result.claims,
        };
        deps.approvals.request({
          id: result.draftApprovalId,
          workspaceId: ctx.instance.workspaceId,
          instanceId: ctx.instance.id,
          kindId: ctx.instance.kindId,
          actionType: REPO_CHANGE_ACTION_TYPE,
          summary,
          draft,
        });
        deps.passContext.markNeedsApproval(ctx.instance.id);
        return {
          status: 'pending_approval',
          approvalId: result.draftApprovalId,
          draftBranch: result.draftBranch,
        };
      },
    },
  ];
}