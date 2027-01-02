jest.setTimeout(120_000);

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentsService } from '../src/core/agents/agents.service';
import { ChangesService } from '../src/core/changes/changes.service';
import { assertGitArgsSafe, defaultGitExec, type GitExecFn } from '../src/core/git/git-exec';
import { GitSettingsWatch } from '../src/core/git/git-settings-watch';
import { GitService } from '../src/core/git/git.service';
import { EventsService } from '../src/core/store/events.service';
import { SqliteStore } from '../src/core/store/sqlite-store';
import { StoreService } from '../src/core/store/store.service';
import { testPack } from './packs/test-pack';
import { createBareOriginFixture } from './fixtures/git/repo-harness';

function git(cwd: string, args: string[]): void {
  execFileSync('git', args, { cwd, stdio: 'pipe' });
}

function createHarness(gitFn?: GitExecFn) {
  const dir = mkdtempSync(join(tmpdir(), 'git-int-'));
  const sqlite = new SqliteStore(join(dir, 'store.sqlite'));
  const store = new StoreService();
  store.attachForTests(sqlite);
  const events = new EventsService();
  events.attachForTests(sqlite);
  const agents = new AgentsService(store);
  agents.registerPackForTests(testPack);
  const changes = new ChangesService();
  const gitService = new GitService(agents, changes, events, store, new GitSettingsWatch(events));
  gitService.attachGitForTests(gitFn ?? defaultGitExec);
  return {
    gitService,
    changes,
    dispose: () => rmSync(dir, { recursive: true, force: true }),
  };
}

const basePropose = {
  publishBranch: 'main',
  buildCommand: 'true',
  kindId: 'test-pack',
  taskId: 'test-pack.sample_task',
  instanceId: 'inst-1',
  workspaceId: 'ws-1',
  summary: 'integration change',
  changeKind: 'noop-change',
  targets: ['README.md'],
};

describe('git integration (AC-3, AC-4, AC-5)', () => {
  it('proposes allowed diff: build, commit with trailer, push without force (AC-3)', async () => {
    const fx = createBareOriginFixture();
    const calls: string[][] = [];
    const recordingGit: GitExecFn = async (cwd, args) => {
      assertGitArgsSafe(args);
      calls.push([...args]);
      return defaultGitExec(cwd, args);
    };
    const h = createHarness(recordingGit);
    try {
      writeFileSync(join(fx.cloneDir, 'README.md'), 'hello world\n');
      const result = await h.gitService.propose({
        ...basePropose,
        workspacePath: fx.cloneDir,
        originUrl: fx.originUrl,
      });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.pushed).toBe(true);
        expect(result.changeId).toMatch(/^[0-9A-Z]{26}$/);
      }

      const logMsg = execFileSync(
        'git',
        ['--git-dir', fx.bareOrigin, 'log', '-1', '--format=%B'],
        { encoding: 'utf8' },
      );
      expect(logMsg).toContain('Agent-Change:');
      expect(logMsg).toContain('test-pack/test-pack.sample_task:');

      const hasForce = calls.some(
        (args) =>
          args.includes('--force') ||
          args.includes('-f') ||
          args.some((a) => a.startsWith('+')),
      );
      expect(hasForce).toBe(false);

      expect(h.changes.listChanges('ws-1')).toHaveLength(1);
    } finally {
      fx.dispose();
      h.dispose();
    }
  });

  it('retries push after ff pull; stays local when still rejected (AC-4)', async () => {
    const fx = createBareOriginFixture();
    const h = createHarness();
    try {
      writeFileSync(join(fx.cloneDir, 'README.md'), 'retry push\n');
      h.gitService.setPushFailuresBeforeSuccess(2);
      const result = await h.gitService.propose({
        ...basePropose,
        workspacePath: fx.cloneDir,
        originUrl: fx.originUrl,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.waiting).toBe('push_rejected');
      }

      const localLog = execFileSync('git', ['log', '--oneline'], {
        cwd: fx.cloneDir,
        encoding: 'utf8',
      });
      expect(localLog.split('\n').filter(Boolean).length).toBeGreaterThan(1);

      const remoteHead = execFileSync(
        'git',
        ['--git-dir', fx.bareOrigin, 'rev-parse', 'main'],
        { encoding: 'utf8' },
      ).trim();
      const localHead = execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: fx.cloneDir,
        encoding: 'utf8',
      }).trim();
      expect(remoteHead).not.toBe(localHead);
    } finally {
      fx.dispose();
      h.dispose();
    }
  });

  it('reverts pushed change; aborts on conflict with clean tree (AC-5)', async () => {
    const fx = createBareOriginFixture();
    const recordingGit: GitExecFn = async (cwd, args) => defaultGitExec(cwd, args);
    const h = createHarness(recordingGit);
    try {
      writeFileSync(join(fx.cloneDir, 'README.md'), 'version-a\n');
      const proposed = await h.gitService.propose({
        ...basePropose,
        workspacePath: fx.cloneDir,
        originUrl: fx.originUrl,
      });
      expect(proposed.ok).toBe(true);
      if (!proposed.ok) return;

      const revertOk = await h.gitService.revert({
        workspacePath: fx.cloneDir,
        publishBranch: 'main',
        buildCommand: 'true',
        originUrl: fx.originUrl,
        kindId: 'test-pack',
        instanceId: 'inst-1',
        workspaceId: 'ws-1',
        changeId: proposed.changeId,
        commitSha: proposed.commitSha,
      });
      expect(revertOk.ok).toBe(true);

      writeFileSync(join(fx.cloneDir, 'conflict.txt'), 'base\n');
      git(fx.cloneDir, ['add', 'conflict.txt']);
      git(fx.cloneDir, ['commit', '-m', 'add conflict base']);
      writeFileSync(join(fx.cloneDir, 'conflict.txt'), 'middle\n');
      git(fx.cloneDir, ['commit', '-am', 'middle']);

      const toRevert = execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: fx.cloneDir,
        encoding: 'utf8',
      }).trim();
      writeFileSync(join(fx.cloneDir, 'conflict.txt'), 'tip\n');
      git(fx.cloneDir, ['commit', '-am', 'tip']);

      const conflict = await h.gitService.revert({
        workspacePath: fx.cloneDir,
        publishBranch: 'main',
        buildCommand: 'true',
        originUrl: fx.originUrl,
        kindId: 'test-pack',
        instanceId: 'inst-1',
        workspaceId: 'ws-1',
        changeId: 'chg-x',
        commitSha: toRevert,
      });
      expect(conflict.ok).toBe(false);
      if (!conflict.ok) {
        expect(conflict.waiting).toBe('revert_conflict');
      }
      const status = execFileSync('git', ['status', '--porcelain'], {
        cwd: fx.cloneDir,
        encoding: 'utf8',
      });
      expect(status.trim()).toBe('');
    } finally {
      fx.dispose();
      h.dispose();
    }
  });
});