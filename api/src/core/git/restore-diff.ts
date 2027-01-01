import { unlinkSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import type { GitExecFn } from './git-exec';
import type { DiffEntry } from './git.types';

/** Also those of submodules (`.git/modules/x/hooks/`), in any case: macOS does not tell them apart. */
const GIT_HOOK = /(^|\/)\.git\/(.*\/)?hooks\//i;

/** The system limits the length of a command. */
const PATHS_PER_CALL = 1000;

export async function restoreRefusedDiff(git: GitExecFn, workspacePath: string, entries: DiffEntry[]): Promise<void> {
  // Without `..`: git refuses a whole call when one path leaves the folder, and `.git/hooks/../../x` is not a hook.
  const added = entries
    .filter((e) => e.change === 'added')
    .map((e) => relative(workspacePath, resolve(workspacePath, e.path)));
  try { await git(workspacePath, ['reset', '--hard', 'HEAD']); } catch { /* ignore */ }
  // An entry may be a file the agent only named. Git clean leaves tracked and ignored files alone.
  await cleanPaths(git, workspacePath, added);
  // Again, for files that a new .gitignore of this change was hiding.
  await cleanPaths(git, workspacePath, added);
  // Git never lists hooks, but would run them.
  for (const path of added.filter((p) => GIT_HOOK.test(p))) {
    try { unlinkSync(resolve(workspacePath, path)); } catch { /* ignore */ }
  }
}

async function cleanPaths(git: GitExecFn, workspacePath: string, paths: string[]): Promise<void> {
  for (let i = 0; i < paths.length; i += PATHS_PER_CALL) {
    const some = paths.slice(i, i + PATHS_PER_CALL).map((path) => `./${path}`);
    try { await git(workspacePath, ['clean', '-fd', '--', ...some]); } catch { /* ignore */ }
  }
}
