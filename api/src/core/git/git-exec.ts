import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export class GitForceForbiddenError extends Error {
  constructor(args: string[]) {
    super(`Force-push or force refspec is forbidden: git ${args.join(' ')}`);
    this.name = 'GitForceForbiddenError';
  }
}

export function assertGitArgsSafe(args: readonly string[]): void {
  for (const arg of args) {
    if (arg === '--force' || arg === '-f' || arg === '--force-with-lease') {
      throw new GitForceForbiddenError([...args]);
    }
    if (arg.startsWith('+')) {
      throw new GitForceForbiddenError([...args]);
    }
  }
}

export interface GitExecResult {
  stdout: string;
  stderr: string;
}

export type GitExecFn = (
  cwd: string,
  args: string[],
) => Promise<GitExecResult>;

export async function defaultGitExec(
  cwd: string,
  args: string[],
): Promise<GitExecResult> {
  assertGitArgsSafe(args);
  try {
    const { stdout, stderr } = await execFileAsync('git', args, {
      cwd,
      maxBuffer: 10 * 1024 * 1024,
    });
    const out = typeof stdout === 'string' ? stdout : stdout != null ? String(stdout) : '';
    const errOut = typeof stderr === 'string' ? stderr : stderr != null ? String(stderr) : '';
    return { stdout: out, stderr: errOut };
  } catch (error: unknown) {
    const err = error as {
      stdout?: string | Buffer;
      stderr?: string | Buffer;
      code?: number | string;
      message?: string;
    };
    const stderr =
      typeof err.stderr === 'string'
        ? err.stderr
        : err.stderr?.toString() ?? '';
    const stdout =
      typeof err.stdout === 'string'
        ? err.stdout
        : err.stdout?.toString() ?? '';
    const code = err.code ?? 1;
    const wrap = new Error(
      `git ${args.join(' ')} failed (${code}): ${stderr || err.message || ''}`.trim(),
    ) as Error & { stdout: string; stderr: string; exitCode: number };
    wrap.stdout = stdout;
    wrap.stderr = stderr;
    wrap.exitCode = typeof code === 'number' ? code : 1;
    throw wrap;
  }
}