import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const BUILD_TIMEOUT_MS = 10 * 60 * 1000;

export async function runWorkspaceBuild(
  cwd: string,
  buildCommand: string,
): Promise<void> {
  const trimmed = buildCommand.trim();
  if (!trimmed) {
    return;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), BUILD_TIMEOUT_MS);
  try {
    await execFileAsync('sh', ['-c', trimmed], {
      cwd,
      signal: controller.signal,
      maxBuffer: 10 * 1024 * 1024,
    });
  } finally {
    clearTimeout(timer);
  }
}