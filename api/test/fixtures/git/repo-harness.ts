import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function git(cwd: string, args: string[]): void {
  execFileSync('git', args, { cwd, stdio: 'pipe' });
}

export interface GitRepoFixture {
  root: string;
  bareOrigin: string;
  cloneDir: string;
  originUrl: string;
  dispose: () => void;
}

export function createBareOriginFixture(): GitRepoFixture {
  const root = mkdtempSync(join(tmpdir(), 'git-fix-'));
  const bareOrigin = join(root, 'origin.git');
  const cloneDir = join(root, 'workspace');
  mkdirSync(bareOrigin);
  mkdirSync(cloneDir);

  git(bareOrigin, ['init', '--bare']);
  git(bareOrigin, ['config', 'user.email', 'test@example.com']);
  git(bareOrigin, ['config', 'user.name', 'Test']);

  git(cloneDir, ['init']);
  git(cloneDir, ['config', 'user.email', 'test@example.com']);
  git(cloneDir, ['config', 'user.name', 'Test']);
  writeFileSync(join(cloneDir, 'README.md'), 'hello\n');
  git(cloneDir, ['add', 'README.md']);
  git(cloneDir, ['commit', '-m', 'init']);
  git(cloneDir, ['branch', '-M', 'main']);

  const originUrl = bareOrigin;
  git(cloneDir, ['remote', 'add', 'origin', originUrl]);
  git(cloneDir, ['push', '-u', 'origin', 'main']);

  return {
    root,
    bareOrigin,
    cloneDir,
    originUrl,
    dispose: () => {
      rmSync(root, { recursive: true, force: true });
    },
  };
}