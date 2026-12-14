jest.setTimeout(120_000);

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultGitExec } from './git-exec';
import { runPreflight } from './preflight';
import { createBareOriginFixture } from '../../../test/fixtures/git/repo-harness';

function git(cwd: string, args: string[]): void {
  execFileSync('git', args, { cwd, stdio: 'pipe' });
}

describe('preflight (AC-1)', () => {
  const gitExec = defaultGitExec;

  it('waits wrong_branch on a feature branch', async () => {
    const fx = createBareOriginFixture();
  try {
      git(fx.cloneDir, ['checkout', '-b', 'feature']);
      const result = await runPreflight(gitExec, {
        workspacePath: fx.cloneDir,
        publishBranch: 'main',
        originUrl: fx.originUrl,
      });
      expect(result).toEqual({
        ok: false,
        waiting: 'wrong_branch',
        detail: 'feature',
      });
    } finally {
      fx.dispose();
    }
  });

  it('waits dirty_tree when there are uncommitted edits', async () => {
    const fx = createBareOriginFixture();
    try {
      writeFileSync(join(fx.cloneDir, 'dirty.txt'), 'x');
      const result = await runPreflight(gitExec, {
        workspacePath: fx.cloneDir,
        publishBranch: 'main',
        originUrl: fx.originUrl,
      });
      expect(result).toEqual({ ok: false, waiting: 'dirty_tree' });
    } finally {
      fx.dispose();
    }
  });

  it('waits not_fast_forward when origin advanced and local cannot ff', async () => {
    const fx = createBareOriginFixture();
    const other = mkdtempSync(join(tmpdir(), 'git-other-'));
    try {
      git(other, ['clone', fx.originUrl, 'repo']);
      const otherRepo = join(other, 'repo');
      git(otherRepo, ['config', 'user.email', 'test@example.com']);
      git(otherRepo, ['config', 'user.name', 'Test']);
      writeFileSync(join(otherRepo, 'remote-only.txt'), 'z');
      git(otherRepo, ['add', 'remote-only.txt']);
      git(otherRepo, ['commit', '-m', 'on origin']);
      git(otherRepo, ['push', 'origin', 'main']);

      writeFileSync(join(fx.cloneDir, 'local-only.txt'), 'y');
      git(fx.cloneDir, ['add', 'local-only.txt']);
      git(fx.cloneDir, ['commit', '-m', 'local']);

      const result = await runPreflight(gitExec, {
        workspacePath: fx.cloneDir,
        publishBranch: 'main',
        originUrl: fx.originUrl,
      });
      expect(result).toEqual({ ok: false, waiting: 'not_fast_forward' });
    } finally {
      fx.dispose();
      rmSync(other, { recursive: true, force: true });
    }
  });
});