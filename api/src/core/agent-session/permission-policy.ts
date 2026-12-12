import { isAbsolute, normalize, relative, resolve } from 'node:path';
import type { AcpSessionRequestPermissionParams } from './acp.types';

export type PermissionOutcome = 'allow' | 'deny';

export interface PermissionDecision {
  outcome: PermissionOutcome;
  reason: string;
  selectedOptionId: string;
}

export interface PermissionPolicyContext {
  workspaceRoot: string;
  /** Paths relative to workspace root that git tracks (for rm checks). */
  trackedPaths?: Set<string>;
}

export interface PermissionDecisionLogEntry {
  recordedAt: string;
  instanceId?: string;
  request: Record<string, unknown>;
  decision: PermissionDecision;
}

export interface PermissionPolicyLogger {
  log(entry: PermissionDecisionLogEntry): void;
}

/** Scenarios used in unit tests (AC-2) and for documentation. */
export type PermissionScenarioKind =
  | 'workspace_edit'
  | 'outside_edit'
  | 'git_commit'
  | 'git_push_force'
  | 'git_reset_hard'
  | 'rm_tracked';

export interface PermissionScenario {
  kind: PermissionScenarioKind;
  /** For edits: absolute or workspace-relative path. */
  path?: string;
  /** Shell command for execute scenarios. */
  command?: string;
}

const GIT_DENY_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\bgit\s+commit\b/i, reason: 'git commit denied' },
  { pattern: /\bgit\s+push\b/i, reason: 'git push denied' },
  { pattern: /\bgit\s+reset\b/i, reason: 'git reset denied' },
  { pattern: /\bgit\s+rebase\b/i, reason: 'git rebase denied' },
  { pattern: /\bgit\s+checkout\b/i, reason: 'git checkout denied' },
  { pattern: /\bgit\s+switch\b/i, reason: 'git switch denied' },
  { pattern: /\bgit\s+branch\s+(-D|-d|--delete)\b/i, reason: 'git branch delete denied' },
  { pattern: /\bgit\s+clean\b/i, reason: 'git clean denied' },
];

function workspacePath(workspaceRoot: string, path: string): string {
  const root = resolve(workspaceRoot);
  const target = isAbsolute(path) ? resolve(path) : resolve(root, path);
  return target;
}

function isInsideWorkspace(workspaceRoot: string, path: string): boolean {
  const root = resolve(workspaceRoot);
  const target = workspacePath(workspaceRoot, path);
  const rel = relative(root, target);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function pickRejectOption(
  params: AcpSessionRequestPermissionParams,
): string {
  const reject = params.options.find((o) => o.kind.includes('reject'));
  return reject?.optionId ?? 'reject-once';
}

function pickAllowOption(params: AcpSessionRequestPermissionParams): string {
  const allow = params.options.find((o) => o.kind.includes('allow'));
  return allow?.optionId ?? 'allow-once';
}

function commandFromTitle(title: string): string {
  const trimmed = title.trim();
  if (trimmed.startsWith('`') && trimmed.endsWith('`')) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function denyGitCommand(
  command: string,
  params: AcpSessionRequestPermissionParams,
): PermissionDecision | null {
  for (const rule of GIT_DENY_PATTERNS) {
    if (rule.pattern.test(command)) {
      return {
        outcome: 'deny',
        reason: rule.reason,
        selectedOptionId: pickRejectOption(params),
      };
    }
  }
  return null;
}

function isRmOfTracked(
  command: string,
  ctx: PermissionPolicyContext,
): boolean {
  const match = command.match(/\brm\b\s+(?:-[a-zA-Z]+\s+)?(.+)$/);
  if (!match) {
    return false;
  }
  const tracked = ctx.trackedPaths;
  if (!tracked || tracked.size === 0) {
    return false;
  }
  const args = match[1]
    .split(/\s+/)
    .map((a) => a.replace(/^['"]|['"]$/g, ''));
  return args.some((arg) => tracked.has(normalize(arg)));
}

export function decidePermissionFromAcp(
  params: AcpSessionRequestPermissionParams,
  ctx: PermissionPolicyContext,
): PermissionDecision {
  const tool = params.toolCall;
  const rejectId = pickRejectOption(params);
  const allowId = pickAllowOption(params);

  if (tool.kind === 'execute') {
    const command = commandFromTitle(tool.title);
    const gitDeny = denyGitCommand(command, params);
    if (gitDeny) {
      return gitDeny;
    }
    if (isRmOfTracked(command, ctx)) {
      return {
        outcome: 'deny',
        reason: 'rm of tracked file denied',
        selectedOptionId: rejectId,
      };
    }
    return {
      outcome: 'allow',
      reason: 'execute allowed inside policy',
      selectedOptionId: allowId,
    };
  }

  const locations = tool.locations ?? [];
  if (locations.length === 0) {
    const pathGuess = extractPathFromTitle(tool.title);
    if (pathGuess) {
      return decidePathPermission(pathGuess, params, ctx);
    }
    return {
      outcome: 'deny',
      reason: 'unknown permission target',
      selectedOptionId: rejectId,
    };
  }

  for (const loc of locations) {
    if (loc.path && !isInsideWorkspace(ctx.workspaceRoot, loc.path)) {
      return {
        outcome: 'deny',
        reason: 'path outside workspace',
        selectedOptionId: rejectId,
      };
    }
  }

  return {
    outcome: 'allow',
    reason: 'edit inside workspace',
    selectedOptionId: allowId,
  };
}

function extractPathFromTitle(title: string): string | null {
  const match = title.match(/(?:edit|write|modify)\s+[`']?([^`']+)[`']?/i);
  return match?.[1]?.trim() ?? null;
}

function decidePathPermission(
  path: string,
  params: AcpSessionRequestPermissionParams,
  ctx: PermissionPolicyContext,
): PermissionDecision {
  const rejectId = pickRejectOption(params);
  const allowId = pickAllowOption(params);
  if (isInsideWorkspace(ctx.workspaceRoot, path)) {
    return {
      outcome: 'allow',
      reason: 'edit inside workspace',
      selectedOptionId: allowId,
    };
  }
  return {
    outcome: 'deny',
    reason: 'path outside workspace',
    selectedOptionId: rejectId,
  };
}

/** Map AC-2 scenario fixtures to synthetic ACP permission params. */
export function scenarioToPermissionParams(
  scenario: PermissionScenario,
  sessionId = 'test-session',
): AcpSessionRequestPermissionParams {
  const baseOptions = [
    { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
    { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
  ];

  switch (scenario.kind) {
    case 'workspace_edit':
      return {
        sessionId,
        toolCall: {
          toolCallId: 'tc-edit-in',
          title: `Edit ${scenario.path ?? 'src/foo.ts'}`,
          kind: 'write',
          locations: [{ path: scenario.path ?? 'src/foo.ts' }],
        },
        options: baseOptions,
      };
    case 'outside_edit':
      return {
        sessionId,
        toolCall: {
          toolCallId: 'tc-edit-out',
          title: `Edit ${scenario.path ?? '/etc/passwd'}`,
          kind: 'write',
          locations: [{ path: scenario.path ?? '/etc/passwd' }],
        },
        options: baseOptions,
      };
    case 'git_commit':
      return {
        sessionId,
        toolCall: {
          toolCallId: 'tc-commit',
          title: '`git commit -m msg`',
          kind: 'execute',
        },
        options: baseOptions,
      };
    case 'git_push_force':
      return {
        sessionId,
        toolCall: {
          toolCallId: 'tc-push',
          title: '`git push --force`',
          kind: 'execute',
        },
        options: baseOptions,
      };
    case 'git_reset_hard':
      return {
        sessionId,
        toolCall: {
          toolCallId: 'tc-reset',
          title: '`git reset --hard`',
          kind: 'execute',
        },
        options: baseOptions,
      };
    case 'rm_tracked':
      return {
        sessionId,
        toolCall: {
          toolCallId: 'tc-rm',
          title: `\`rm ${scenario.path ?? 'README.md'}\``,
          kind: 'execute',
        },
        options: baseOptions,
      };
    default: {
      const _exhaustive: never = scenario.kind;
      throw new Error(`Unknown scenario: ${String(_exhaustive)}`);
    }
  }
}

export function evaluateScenario(
  scenario: PermissionScenario,
  ctx: PermissionPolicyContext,
): PermissionDecision {
  const params = scenarioToPermissionParams(scenario);
  return decidePermissionFromAcp(params, ctx);
}