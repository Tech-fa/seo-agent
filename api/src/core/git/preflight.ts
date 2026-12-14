import type { GitExecFn } from './git-exec';
import type { PreflightInput, PreflightOutcome } from './git.types';

export type { PreflightInput };

export async function runPreflight(
  git: GitExecFn,
  input: PreflightInput,
): Promise<PreflightOutcome> {
  const { workspacePath, publishBranch } = input;

  let branch = '';
  try {
    const r = await git(workspacePath, ['rev-parse', '--abbrev-ref', 'HEAD']);
    branch = r.stdout.trim();
  } catch {
    return { ok: false, waiting: 'wrong_branch', detail: 'not a git repo' };
  }

  if (branch !== publishBranch) {
    return { ok: false, waiting: 'wrong_branch', detail: branch };
  }

  try {
    const status = await git(workspacePath, ['status', '--porcelain']);
    if (status.stdout.trim()) {
      return { ok: false, waiting: 'dirty_tree' };
    }
  } catch {
    return { ok: false, waiting: 'dirty_tree' };
  }

  if (input.originUrl) {
    try {
      await git(workspacePath, ['fetch', 'origin']);
    } catch {
      return { ok: false, waiting: 'not_fast_forward', detail: 'fetch failed' };
    }

    try {
      await git(workspacePath, [
        'merge',
        '--ff-only',
        `origin/${publishBranch}`,
      ]);
    } catch {
      return { ok: false, waiting: 'not_fast_forward' };
    }
  }

  return { ok: true };
}