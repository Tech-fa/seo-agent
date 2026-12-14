import type { IGitService } from '../git/git.service.interface';
import type { PassContextStore } from './pass-context.store';
import type { RegisteredTool } from './tool.types';

export function createGitTools(deps: {
  git: IGitService;
  passContext: PassContextStore;
}): RegisteredTool[] {
  return [
    {
      name: 'git.propose',
      description:
        'Propose a repository change: guard, build, commit with Agent-Change trailer, and push.',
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
        const result = await deps.git.propose({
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
        });
        return result;
      },
    },
  ];
}