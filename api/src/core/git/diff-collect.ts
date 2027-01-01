import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { GitExecFn } from './git-exec';
import type { DiffEntry } from './git.types';

/** Include propose targets that exist on disk but git will not index (e.g. `.git/` segments). */
export function mergeProposeTargets(
  workspacePath: string,
  entries: DiffEntry[],
  targets: string[],
): void {
  const root = resolve(workspacePath);
  for (const raw of targets) {
    const path = raw.replace(/^\.\//, '').replace(/\\/g, '/');
    if (!path || entries.some((e) => e.path === path)) {
      continue;
    }
    const full = resolve(root, path);
    if (full.startsWith(`${root}/`) && existsSync(full)) {
      entries.push({ path, change: 'added' });
    }
  }
}

function parseNameStatusLine(line: string): DiffEntry | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  const parts = trimmed.split('\t');
  if (parts.length < 2) return null;
  const status = parts[0] ?? '';
  if (status.startsWith('R') || status.startsWith('C')) {
    const oldPath = parts[1];
    const newPath = parts[2];
    if (!oldPath || !newPath) return null;
    return { path: newPath, previousPath: oldPath, change: 'renamed' };
  }
  const path = parts[1];
  if (!path) return null;
  if (status === 'A' || status === '??') return { path, change: 'added' };
  if (status === 'D') return { path, change: 'deleted' };
  if (status === 'M' || status.includes('M')) return { path, change: 'modified' };
  return { path, change: 'modified' };
}

/** Without this git writes `café.html` as `"caf\\303\\251.html"`, which no command finds. */
function withPlainPaths(git: GitExecFn): GitExecFn {
  return (cwd, args) => git(cwd, ['-c', 'core.quotepath=false', ...args]);
}

export async function collectWorkingTreeDiff(
  gitExec: GitExecFn,
  cwd: string,
): Promise<{ entries: DiffEntry[]; unifiedDiff: string }> {
  const git = withPlainPaths(gitExec);
  let statusOut = '';
  try {
    // Without --untracked-files=all a new folder is one "dir/" entry, and path
    // checks (the guard's allowed sources) see the folder instead of its files.
    // Without -z, names with spaces or accents come quoted and match no path.
    const r = await git(cwd, ['status', '--porcelain', '--untracked-files=all', '-z']);
    statusOut = r.stdout;
  } catch {
    statusOut = '';
  }

  const entries: DiffEntry[] = [];
  const rows = statusOut.split('\0');
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]!;
    if (!row) continue;
    const code = row.slice(0, 2);
    const path = row.slice(3);
    if (code.includes('R')) {
      // The old name follows as a row of its own.
      i += 1;
      const from = rows[i];
      if (from) {
        entries.push({ path, previousPath: from, change: 'renamed' });
      }
      continue;
    }
    if (code.includes('C')) {
      // A staged copy (status.renames=copies) also has its source in the next row.
      i += 1;
      entries.push({ path, change: 'added' });
      continue;
    }
    if (code.includes('D')) entries.push({ path, change: 'deleted' });
    else if (code.includes('A') || code.includes('?')) {
      entries.push({ path, change: 'added' });
    } else {
      entries.push({ path, change: 'modified' });
    }
  }

  let unifiedDiff = '';
  try {
    const diff = await git(cwd, ['diff', 'HEAD']);
    unifiedDiff = diff.stdout;
  } catch {
    unifiedDiff = '';
  }
  try {
    const untracked = await git(cwd, [
      'ls-files',
      '--others',
      '--exclude-standard',
      '-z',
    ]);
    for (const line of untracked.stdout.split('\0')) {
      if (!line) continue;
      if (!entries.some((e) => e.path === line)) {
        entries.push({ path: line, change: 'added' });
      }
    }
  } catch {
    // ignore
  }

  const diffChunks: string[] = unifiedDiff ? [unifiedDiff] : [];
  for (const entry of entries) {
    if (entry.change !== 'added') continue;
    try {
      const part = await git(cwd, ['diff', '--no-index', '/dev/null', entry.path]);
      diffChunks.push(part.stdout);
    } catch (error: unknown) {
      const err = error as { stdout?: string };
      if (err.stdout) diffChunks.push(err.stdout);
    }
  }
  unifiedDiff = diffChunks.filter(Boolean).join('\n') || entries.map((e) => `${e.change}\t${e.path}`).join('\n');

  return { entries, unifiedDiff };
}

export async function collectLatestCommitDiff(
  gitExec: GitExecFn,
  cwd: string,
): Promise<{ entries: DiffEntry[]; unifiedDiff: string }> {
  const git = withPlainPaths(gitExec);
  const parent = await git(cwd, ['rev-parse', 'HEAD^']);
  const base = parent.stdout.trim();
  const nameStatus = await git(cwd, ['diff', '--name-status', base, 'HEAD']);
  const entries: DiffEntry[] = [];
  for (const line of nameStatus.stdout.split('\n')) {
    const entry = parseNameStatusLine(line);
    if (entry) entries.push(entry);
  }
  const unified = await git(cwd, ['diff', base, 'HEAD']);
  return { entries, unifiedDiff: unified.stdout };
}