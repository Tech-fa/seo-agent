import { unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import type { GitExecFn } from './git-exec';
import type { DiffEntry } from './git.types';

export async function restoreRefusedDiff(git: GitExecFn, workspacePath: string, entries: DiffEntry[]): Promise<void> {
  const added = entries.filter((e) => e.change === 'added').map((e) => e.path);
  try { await git(workspacePath, ['reset', '--hard', 'HEAD']); } catch { /* ignore */ }
  for (const rel of added) {
    try { unlinkSync(resolve(workspacePath, rel)); } catch { /* ignore */ }
  }
  if (added.length) {
    try { await git(workspacePath, ['clean', '-fd', '--', ...added]); } catch { /* ignore */ }
  }
}
