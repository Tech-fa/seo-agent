import { execFileSync } from 'node:child_process';
import { stripGitRemoteCredentials } from './strip-git-credentials';

export interface GitFacts {
  git: boolean;
  gitOrigin: string | null;
  gitBranch: string | null;
}

/** Null when the command fails. */
export function runGit(cwd: string, args: string[]): string | null {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

export function readGitFacts(resolvedPath: string): GitFacts {
  const inside = runGit(resolvedPath, ['rev-parse', '--is-inside-work-tree']);
  if (inside !== 'true') {
    return { git: false, gitOrigin: null, gitBranch: null };
  }

  const originRaw = runGit(resolvedPath, ['remote', 'get-url', 'origin']);
  const branch = runGit(resolvedPath, ['branch', '--show-current']);

  return {
    git: true,
    gitOrigin: originRaw
      ? stripGitRemoteCredentials(originRaw)
      : null,
    gitBranch: branch || null,
  };
}