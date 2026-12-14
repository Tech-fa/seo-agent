import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { StoreService } from '../store/store.service';
import { WORKSPACES_COLLECTION } from '../workspaces/workspace.types';
import { runPlatformGuard } from './git-guard';
import type { IGitService, ProposeChangeInput, ProposeChangeResult } from './git.service.interface';

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

@Injectable()
export class GitService implements IGitService {
  readonly moduleId = 'git' as const;

  constructor(private readonly store: StoreService) {}

  propose(input: ProposeChangeInput): ProposeChangeResult {
    const workspace = this.store.get(WORKSPACES_COLLECTION, input.workspaceId);
    if (!workspace?.realPath) {
      throw new Error('Workspace not found');
    }
    const cwd = String(workspace.realPath);
    const publishBranch = String(workspace.publishBranch || 'main');
    const targets = input.targets.map((t) => t.replace(/^\.\//, ''));

    const guard = runPlatformGuard(cwd, targets);
    if (!guard.ok) {
      throw new Error(`guard_refused:${guard.rule}`);
    }

    const branch = git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']);
    if (branch !== publishBranch) {
      throw new Error(`guard_refused:publish_branch (${branch} !== ${publishBranch})`);
    }

    const changeId = randomUUID();
    const trailer = `Agent-Change: ${changeId}`;
    const message = `${input.kindId}/${input.taskSlug}: ${input.summary}\n\n${trailer}`;

    for (const target of targets) {
      git(cwd, ['add', '--', target]);
    }

    if (input.buildCommand?.trim()) {
      execFileSync(input.buildCommand, {
        cwd,
        shell: true,
        stdio: 'pipe',
        timeout: 10 * 60 * 1000,
      });
    }

    git(cwd, ['commit', '-m', message]);
    const commitSha = git(cwd, ['rev-parse', 'HEAD']);

    const origin = 'origin';
    try {
      git(cwd, ['push', origin, 'HEAD']);
    } catch {
      git(cwd, ['pull', '--ff-only', origin, publishBranch]);
      git(cwd, ['push', origin, 'HEAD']);
    }

    return { changeId, commitSha, trailer };
  }
}