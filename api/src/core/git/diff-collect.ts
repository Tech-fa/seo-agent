import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { GitExecError, type GitExecFn } from './git-exec';
import type { CollectedDiff, DiffEntry } from './git.types';

/** The guard reads the diff as text, so the git settings of a person or repository must not change it. */
const FIXED_OPTIONS = ['--no-color', '--no-relative', '--find-renames'];
export const PATCH_OPTIONS = [
  ...FIXED_OPTIONS,
  '--no-ext-diff',
  '--no-textconv',
  '--unified=3',
  '--inter-hunk-context=0',
  '--src-prefix=a/',
  '--dst-prefix=b/',
  '--submodule=short',
];

/** Files that are never text. SVG is not here: it is text, and can hold links and scripts. */
const BINARY_ASSET =
  /\.(png|jpe?g|gif|webp|avif|ico|bmp|tiff?|heic|woff2?|ttf|otf|eot|pdf|mp4|webm|mov|mp3|ogg|wav)$/i;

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

/** Settings that have no option of their own in `git diff`. */
const FIXED_CONFIG = [
  // Without this git writes `café.html` as `"caf\\303\\251.html"`, which no command finds.
  '-c', 'core.quotepath=false',
  // When true, an empty line around a change loses its leading space, and rules that count lines miss it.
  '-c', 'diff.suppressBlankEmpty=false',
];

function withFixedConfig(git: GitExecFn): GitExecFn {
  return (cwd, args) => git(cwd, [...FIXED_CONFIG, ...args]);
}

function describeFailure(error: unknown): string {
  const reason = error instanceof GitExecError ? error.reason : String(error);
  return `Cannot read the diff: ${reason}`;
}

/** The first file whose text the diff does not show: marked `-diff`, UTF-16, or not text at all. */
function findHiddenFile(unifiedDiff: string): string | null {
  // Lines of a file start with "+", "-" or a space, so only git itself writes these two.
  for (const part of `\n${unifiedDiff}`.split('\ndiff --git ').slice(1)) {
    // With the attribute `diff`, git prints UTF-16 as if it were text: every other byte is NUL.
    if (!part.includes('\nBinary files ') && !part.includes('\0')) continue;
    const names = part.split('\n', 1)[0]!.replace(/"$/, '');
    const path = names.replace(/^.* "?b\//, '');
    if (!BINARY_ASSET.test(path)) {
      return `Cannot check ${path}: git does not show it as readable text. Save it as UTF-8, without the attribute -diff`;
    }
  }
  return null;
}

/** A new file is not in `git diff HEAD`. */
async function diffNewFile(git: GitExecFn, cwd: string, path: string): Promise<string> {
  try {
    const part = await git(cwd, ['diff', ...PATCH_OPTIONS, '--no-index', '--', '/dev/null', path]);
    return part.stdout;
  } catch (error: unknown) {
    // Exit code 1 means the files differ, but also that git could not open one. Then it prints no diff.
    if (error instanceof GitExecError && error.exitCode === 1 && error.stdout) {
      return error.stdout;
    }
    throw error;
  }
}

export async function collectWorkingTreeDiff(
  gitExec: GitExecFn,
  cwd: string,
): Promise<CollectedDiff> {
  const git = withFixedConfig(gitExec);
  // Collecting goes on after a failure: the entries say which files to restore.
  const failures: string[] = [];
  let statusOut = '';
  try {
    // Without --untracked-files=all a new folder is one "dir/" entry, and path
    // checks (the guard's allowed sources) see the folder instead of its files.
    // Without -z, names with spaces or accents come quoted and match no path.
    const r = await git(cwd, ['status', '--porcelain', '--untracked-files=all', '-z']);
    statusOut = r.stdout;
  } catch (error: unknown) {
    failures.push(describeFailure(error));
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

  const diffChunks: string[] = [];
  try {
    const diff = await git(cwd, ['diff', ...PATCH_OPTIONS, 'HEAD']);
    diffChunks.push(diff.stdout);
  } catch (error: unknown) {
    failures.push(describeFailure(error));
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
  } catch (error: unknown) {
    failures.push(describeFailure(error));
  }

  for (const entry of entries) {
    if (entry.change !== 'added') continue;
    try {
      diffChunks.push(await diffNewFile(git, cwd, entry.path));
    } catch (error: unknown) {
      failures.push(describeFailure(error));
    }
  }
  const unifiedDiff = diffChunks.filter(Boolean).join('\n');

  return { entries, unifiedDiff, diffProblem: failures[0] ?? findHiddenFile(unifiedDiff) };
}

export async function collectLatestCommitDiff(
  gitExec: GitExecFn,
  cwd: string,
): Promise<CollectedDiff> {
  const git = withFixedConfig(gitExec);
  const entries: DiffEntry[] = [];
  try {
    const nameStatus = await git(cwd, ['diff', ...FIXED_OPTIONS, '--name-status', 'HEAD^', 'HEAD']);
    for (const line of nameStatus.stdout.split('\n')) {
      const entry = parseNameStatusLine(line);
      if (entry) entries.push(entry);
    }
    const { stdout } = await git(cwd, ['diff', ...PATCH_OPTIONS, 'HEAD^', 'HEAD']);
    return { entries, unifiedDiff: stdout, diffProblem: findHiddenFile(stdout) };
  } catch (error: unknown) {
    return { entries, unifiedDiff: '', diffProblem: describeFailure(error) };
  }
}