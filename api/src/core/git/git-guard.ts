import { relative, resolve } from 'node:path';

const SECRET_PATTERN =
  /(^|\/)(\.env|.*\.pem|.*\.key|id_rsa[^/]*|credentials[^/]*)(\/|$)/i;

export interface GuardRefusal {
  ok: false;
  rule: string;
}

export interface GuardSuccess {
  ok: true;
}

export type GuardResult = GuardSuccess | GuardRefusal;

export function runPlatformGuard(
  workspacePath: string,
  targets: string[],
): GuardResult {
  const root = resolve(workspacePath);

  for (const target of targets) {
    const abs = resolve(root, target);
    const rel = relative(root, abs);
    if (rel.startsWith('..') || rel.includes('..')) {
      return { ok: false, rule: 'paths_inside_workspace' };
    }
    if (target.includes('.git/') || target.startsWith('.git/')) {
      return { ok: false, rule: 'no_git_metadata' };
    }
    if (SECRET_PATTERN.test(target)) {
      return { ok: false, rule: 'no_secret_files' };
    }
  }

  return { ok: true };
}