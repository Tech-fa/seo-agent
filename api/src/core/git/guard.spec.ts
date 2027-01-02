jest.setTimeout(120_000);

import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { SqliteStore } from '../store/sqlite-store';
import { EventsService } from '../store/events.service';
import { StoreService } from '../store/store.service';
import { AgentsService } from '../agents/agents.service';
import { ChangesService } from '../changes/changes.service';
import { testPack } from '../../../test/packs/test-pack';
import { defaultGitExec } from './git-exec';
import { GitSettingsWatch } from './git-settings-watch';
import { GitService } from './git.service';
import { createBareOriginFixture } from '../../../test/fixtures/git/repo-harness';

function git(cwd: string, args: string[]): void {
  execFileSync('git', args, { cwd, stdio: 'pipe' });
}

function isClean(cwd: string): boolean {
  const out = execFileSync('git', ['status', '--porcelain'], {
    cwd,
    encoding: 'utf8',
  });
  return out.trim() === '';
}

function createGitHarness() {
  const dir = mkdtempSync(join(tmpdir(), 'guard-spec-'));
  const sqlite = new SqliteStore(join(dir, 'store.sqlite'));
  const store = new StoreService();
  store.attachForTests(sqlite);
  const events = new EventsService();
  events.attachForTests(sqlite);
  const agents = new AgentsService(store);
  agents.registerPackForTests(testPack);
  const changes = new ChangesService();
  const gitService = new GitService(agents, changes, events, store, new GitSettingsWatch(events));
  gitService.attachGitForTests(defaultGitExec);
  return { gitService, changes, events, dispose: () => rmSync(dir, { recursive: true, force: true }) };
}

describe('guard (AC-2)', () => {
  const basePropose = {
    publishBranch: 'main',
    buildCommand: 'true',
    kindId: 'test-pack',
    taskId: 'test-pack.sample_task',
    instanceId: 'inst-1',
    workspaceId: 'ws-1',
    summary: 'test',
    changeKind: 'noop-change',
    targets: [],
  };

  it('refuses .env, restores tree, records refusal', async () => {
    const fx = createBareOriginFixture();
    const h = createGitHarness();
    try {
      writeFileSync(join(fx.cloneDir, '.env'), 'SECRET=1\n');
      const result = await h.gitService.propose({
        ...basePropose,
        workspacePath: fx.cloneDir,
        originUrl: fx.originUrl,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.refusal?.ruleId).toBe('platform.secrets');
      }
      expect(isClean(fx.cloneDir)).toBe(true);
      expect(() => readFileSync(join(fx.cloneDir, '.env'))).toThrow();
      expect(h.changes.listGuardRefusals('ws-1')).toHaveLength(1);
    } finally {
      fx.dispose();
      h.dispose();
    }
  });

  it('keeps an unchanged file that a refused change only named', async () => {
    const fx = createBareOriginFixture();
    const h = createGitHarness();
    try {
      const [tracked] = execFileSync('git', ['ls-files'], { cwd: fx.cloneDir, encoding: 'utf8' }).split('\n');
      writeFileSync(join(fx.cloneDir, '.env'), 'SECRET=1\n');
      const result = await h.gitService.propose({
        ...basePropose,
        workspacePath: fx.cloneDir,
        originUrl: fx.originUrl,
        targets: [tracked!],
      });
      expect(result.ok).toBe(false);
      expect(isClean(fx.cloneDir)).toBe(true);
    } finally {
      fx.dispose();
      h.dispose();
    }
  });

  it('refuses .git/hooks edits', async () => {
    const fx = createBareOriginFixture();
    const h = createGitHarness();
    try {
      const hookDir = join(fx.cloneDir, 'w', '.git', 'hooks');
      mkdirSync(hookDir, { recursive: true });
      writeFileSync(join(hookDir, 'pre-push'), '#!/bin/sh\nexit 0\n');
      const result = await h.gitService.propose({
        ...basePropose,
        workspacePath: fx.cloneDir,
        originUrl: fx.originUrl,
        targets: ['w/.git/hooks/pre-push'],
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.refusal?.ruleId).toBe('platform.git-metadata');
      }
      expect(isClean(fx.cloneDir)).toBe(true);
    } finally {
      fx.dispose();
      h.dispose();
    }
  });

  it.each(['.GIT/hooks/pre-push', 'w/.GIT/hooks/pre-push', 'w/.Git/Config'])(
    'refuses %s, whatever the case of the letters',
    async (path) => {
      const fx = createBareOriginFixture();
      const h = createGitHarness();
      try {
        mkdirSync(dirname(join(fx.cloneDir, path)), { recursive: true });
        writeFileSync(join(fx.cloneDir, path), 'x');
        const result = await h.gitService.propose({
          ...basePropose,
          workspacePath: fx.cloneDir,
          originUrl: fx.originUrl,
          targets: [path],
        });
        expect(result).toMatchObject({ ok: false, refusal: { ruleId: 'platform.git-metadata' } });
      } finally {
        fx.dispose();
        h.dispose();
      }
    },
  );

  it('refuses file deletion (allowance 0)', async () => {
    const fx = createBareOriginFixture();
    const h = createGitHarness();
    try {
      unlinkSync(join(fx.cloneDir, 'README.md'));
      git(fx.cloneDir, ['add', 'README.md']);
      const result = await h.gitService.propose({
        ...basePropose,
        workspacePath: fx.cloneDir,
        originUrl: fx.originUrl,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.refusal?.ruleId).toBe('platform.deletions');
      }
      expect(isClean(fx.cloneDir)).toBe(true);
      expect(readFileSync(join(fx.cloneDir, 'README.md'), 'utf8')).toContain('hello');
    } finally {
      fx.dispose();
      h.dispose();
    }
  });

  it('refuses mandatory test-pack rule and restores tree', async () => {
    const fx = createBareOriginFixture();
    const h = createGitHarness();
    try {
      writeFileSync(
        join(fx.cloneDir, 'note.txt'),
        'FORBIDDEN_MARKER\n',
      );
      const result = await h.gitService.propose({
        ...basePropose,
        workspacePath: fx.cloneDir,
        originUrl: fx.originUrl,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.refusal?.ruleId).toBe('test-pack.no-forbidden-marker');
      }
      expect(isClean(fx.cloneDir)).toBe(true);
    } finally {
      fx.dispose();
      h.dispose();
    }
  });
});