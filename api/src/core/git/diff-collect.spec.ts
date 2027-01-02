import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectLatestCommitDiff, collectWorkingTreeDiff } from './diff-collect';
import { defaultGitExec } from './git-exec';
import { restoreRefusedDiff } from './restore-diff';

describe('changed files in a real repository', () => {
  let root: string;
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], {
      cwd: root, encoding: 'utf8', stdio: 'pipe',
    });
  const changes = async () => {
    const { entries } = await collectWorkingTreeDiff(defaultGitExec, root);
    return entries.map((e) => [e.change, e.path, e.previousPath].filter(Boolean).join(' | ')).sort();
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'diff-collect-'));
    git('init');
    writeFileSync(join(root, 'old name.md'), 'A page with some text in it.\n'.repeat(5));
    writeFileSync(join(root, 'été.md'), 'Summer\n');
    git('add', '.');
    git('commit', '-m', 'site');
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const addFolder = () => {
    mkdirSync(join(root, 'new folder/toîture'), { recursive: true });
    writeFileSync(join(root, 'new folder/a.md'), 'a');
    writeFileSync(join(root, 'new folder/roof repair.md'), 'b');
    writeFileSync(join(root, 'new folder/toîture/é -> "x".md'), 'c');
  };

  it('lists every file of a new folder by its real name', async () => {
    addFolder();
    expect(await changes()).toEqual([
      'added | new folder/a.md',
      'added | new folder/roof repair.md',
      'added | new folder/toîture/é -> "x".md',
    ]);
  });

  it('names changed, deleted and renamed files as they are on disk', async () => {
    writeFileSync(join(root, 'été.md'), 'Changed\n');
    expect(await changes()).toEqual(['modified | été.md']);
    rmSync(join(root, 'été.md'));
    renameSync(join(root, 'old name.md'), join(root, 'nouveau né.md'));
    git('add', '-A');
    addFolder();
    expect(await changes()).toEqual([
      'added | new folder/a.md',
      'added | new folder/roof repair.md',
      'added | new folder/toîture/é -> "x".md',
      'deleted | été.md',
      'renamed | nouveau né.md | old name.md',
    ]);
  });

  it('lists a staged copy as one new file', async () => {
    git('config', 'status.renames', 'copies');
    copyFileSync(join(root, 'old name.md'), join(root, 'copy.md'));
    writeFileSync(join(root, 'old name.md'), 'A page with some text in it.\n'.repeat(6));
    git('add', '-A');
    expect(await changes()).toEqual(['added | copy.md', 'modified | old name.md']);
  });

  it('leaves nothing behind when the change is refused', async () => {
    addFolder();
    const { entries } = await collectWorkingTreeDiff(defaultGitExec, root);
    await restoreRefusedDiff(defaultGitExec, root, entries);
    expect(await changes()).toEqual([]);
  });

  it('keeps the space before an empty line with diff.suppressBlankEmpty=true', async () => {
    writeFileSync(join(root, 'été.md'), 'Summer\n\nWarm\n');
    git('commit', '-am', 'empty line');
    git('config', 'diff.suppressBlankEmpty', 'true');
    writeFileSync(join(root, 'été.md'), 'Summer\n\nHot\n');
    const { unifiedDiff } = await collectWorkingTreeDiff(defaultGitExec, root);
    expect(unifiedDiff).toContain(' Summer\n \n-Warm\n+Hot\n');
  });

  it('gives the real names in a commit too', async () => {
    writeFileSync(join(root, 'été.md'), 'Changed\n');
    git('commit', '-am', 'change');
    const { entries } = await collectLatestCommitDiff(defaultGitExec, root);
    expect(entries).toEqual([{ path: 'été.md', change: 'modified' }]);
  });
});
