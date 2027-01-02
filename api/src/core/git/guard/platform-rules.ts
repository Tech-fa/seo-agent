import { resolve } from 'node:path';
import type { GuardRefusal, GuardRule } from '../../sdk/guard-rule';
import type { DiffEntry } from '../git.types';
import { PLATFORM_GUARD_RULE } from './platform-rule-ids';

const LOCKFILE_NAMES = new Set([
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
]);

const SECRET_PATTERNS: { id: string; test: (path: string) => boolean }[] = [
  {
    id: 'env',
    test: (p) => {
      const base = p.split('/').pop() ?? p;
      return base === '.env' || base.startsWith('.env.');
    },
  },
  { id: 'pem', test: (p) => p.endsWith('.pem') },
  { id: 'key', test: (p) => p.endsWith('.key') },
  {
    id: 'id-rsa',
    test: (p) => {
      const base = p.split('/').pop() ?? p;
      return base.startsWith('id_rsa');
    },
  },
  {
    id: 'credentials',
    test: (p) => {
      const base = (p.split('/').pop() ?? p).toLowerCase();
      return base.includes('credentials');
    },
  },
];

function isGitMetadataPath(path: string): boolean {
  // In any case: on a Mac, `.GIT/hooks` is the same folder.
  const normalized = path.replace(/\\/g, '/').toLowerCase();
  if (normalized === '.git' || normalized.startsWith('.git/')) return true;
  if (normalized.includes('/.git/config')) return true;
  if (normalized.includes('/.git/hooks/')) return true;
  return false;
}

function pathInsideWorkspace(workspacePath: string, filePath: string): boolean {
  const root = resolve(workspacePath);
  const full = resolve(workspacePath, filePath);
  return full === root || full.startsWith(`${root}/`);
}

function lockfileOnly(entries: DiffEntry[]): boolean {
  if (entries.length === 0) return false;
  return entries.every((e) => {
    const base = e.path.split('/').pop() ?? e.path;
    return LOCKFILE_NAMES.has(base);
  });
}

export function createPlatformGuardRules(
  deletionAllowance: number,
): GuardRule[] {
  return [
    {
      id: PLATFORM_GUARD_RULE.PATHS_IN_WORKSPACE,
      description: 'Paths must stay inside the workspace',
      mandatory: true,
      inspect(_diff, ctx) {
        const refusals: GuardRefusal[] = [];
        for (const entry of ctx.paths) {
          if (!pathInsideWorkspace(ctx.workspacePath, entry.path)) {
            refusals.push({
              ruleId: PLATFORM_GUARD_RULE.PATHS_IN_WORKSPACE,
              message: `Path outside workspace: ${entry.path}`,
            });
          }
          if (entry.previousPath && !pathInsideWorkspace(ctx.workspacePath, entry.previousPath)) {
            refusals.push({
              ruleId: PLATFORM_GUARD_RULE.PATHS_IN_WORKSPACE,
              message: `Path outside workspace: ${entry.previousPath}`,
            });
          }
        }
        return refusals;
      },
    },
    {
      id: PLATFORM_GUARD_RULE.SECRETS,
      description: 'Secret-pattern files are forbidden',
      mandatory: true,
      inspect(_diff, ctx) {
        const refusals: GuardRefusal[] = [];
        for (const entry of ctx.paths) {
          for (const pat of SECRET_PATTERNS) {
            if (pat.test(entry.path)) {
              refusals.push({
                ruleId: PLATFORM_GUARD_RULE.SECRETS,
                message: `Secret-pattern file refused (${pat.id}): ${entry.path}`,
              });
            }
          }
        }
        return refusals;
      },
    },
    {
      id: PLATFORM_GUARD_RULE.GIT_METADATA,
      description: 'Git configuration and hooks cannot change',
      mandatory: true,
      inspect(_diff, ctx) {
        const refusals: GuardRefusal[] = [];
        for (const entry of ctx.paths) {
          if (isGitMetadataPath(entry.path)) {
            refusals.push({
              ruleId: PLATFORM_GUARD_RULE.GIT_METADATA,
              message: `Git metadata change refused: ${entry.path}`,
            });
          }
        }
        return refusals;
      },
    },
    {
      id: PLATFORM_GUARD_RULE.DELETIONS,
      description: 'File deletions over pack allowance are forbidden',
      mandatory: true,
      inspect(_diff, ctx) {
        if (ctx.isRevert) return [];
        const deletions = ctx.paths.filter((e) => e.change === 'deleted').length;
        if (deletions > deletionAllowance) {
          return [
            {
              ruleId: PLATFORM_GUARD_RULE.DELETIONS,
              message: `Deletion count ${deletions} exceeds allowance ${deletionAllowance}`,
            },
          ];
        }
        return [];
      },
    },
    {
      id: PLATFORM_GUARD_RULE.LOCKFILE_ONLY,
      description: 'Lockfile-only churn is forbidden',
      mandatory: true,
      inspect(_diff, ctx) {
        if (ctx.isRevert) return [];
        if (lockfileOnly(ctx.paths)) {
          return [
            {
              ruleId: PLATFORM_GUARD_RULE.LOCKFILE_ONLY,
              message: 'Diff contains only lockfile changes',
            },
          ];
        }
        return [];
      },
    },
    {
      id: PLATFORM_GUARD_RULE.READABLE_DIFF,
      description: 'A change that cannot be read in full is forbidden',
      mandatory: true,
      inspect(_diff, ctx) {
        if (ctx.diffProblem === null) return [];
        return [{ ruleId: PLATFORM_GUARD_RULE.READABLE_DIFF, message: ctx.diffProblem }];
      },
    },
  ];
}