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

/** Git output above this is cut off, so the call fails. */
const MAX_OUTPUT_MB = 10;

export class GitExecError extends Error {
  constructor(
    message: string,
    /** The message without the command. */
    readonly reason: string,
    readonly stdout: string,
    readonly stderr: string,
    /** Null when git did not end by itself: it was stopped, or never started. */
    readonly exitCode: number | null,
  ) {
    super(message);
    this.name = 'GitExecError';
  }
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
      maxBuffer: MAX_OUTPUT_MB * 1024 * 1024,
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
    const reason =
      err.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
        ? `the output is larger than ${MAX_OUTPUT_MB} MB`
        : stderr || err.message || '';
    throw new GitExecError(
      `git ${args.join(' ')} failed (${err.code ?? 'stopped'}): ${reason}`.trim(),
      reason.trim(),
      stdout,
      stderr,
      typeof err.code === 'number' ? err.code : null,
    );
  }
}