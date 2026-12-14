import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SqliteStore } from '../store/sqlite-store';
import { EventsService } from '../store/events.service';
import { StoreService } from '../store/store.service';
import type { IInstancesService } from '../instances/instances.service.interface';
import {
  WorkspaceDomainError,
  WorkspaceErrorCode,
} from './workspace.errors';
import { WorkspacesService } from './workspaces.service';

function initGitRepo(dir: string, originUrl: string): void {
  execFileSync('git', ['init'], { cwd: dir });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: dir });
  writeFileSync(join(dir, 'README.md'), 'hi');
  execFileSync('git', ['add', 'README.md'], { cwd: dir });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: dir });
  execFileSync('git', ['branch', '-M', 'main'], { cwd: dir });
  execFileSync('git', ['remote', 'add', 'origin', originUrl], { cwd: dir });
}

function createHarness(instances?: Partial<IInstancesService>) {
  const dir = mkdtempSync(join(tmpdir(), 'ws-spec-'));
  const sqlite = new SqliteStore(join(dir, 'store.sqlite'));
  const store = new StoreService();
  store.attachForTests(sqlite);
  const events = new EventsService();
  events.attachForTests(sqlite);

  const inst: IInstancesService = {
    moduleId: 'instances',
    list: jest.fn(() => []),
    get: jest.fn(() => null),
    create: jest.fn(),
    patchSettings: jest.fn(),
    patchProfile: jest.fn(),
    transitionState: jest.fn(),
    resumeFromWait: jest.fn(),
    writeDiscoveryProfile: jest.fn(),
    incrementBudget: jest.fn(),
    budgetLeft: jest.fn(() => 0),
    pauseInstancesForWorkspace: jest.fn(),
    resumeInstancesForWorkspace: jest.fn(),
    archiveInstancesForWorkspace: jest.fn(),
    ...instances,
  };

  const service = new WorkspacesService(store, events, inst);
  service.onModuleInit();

  return {
    service,
  sqlite,
  instances: inst,
    cleanup: () => {
      sqlite.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

describe('WorkspacesService', () => {
  describe('AC-1 (FR-WS-01)', () => {
    it('refuses a missing path with WORKSPACE_PATH_NOT_FOUND', () => {
      const { service, cleanup } = createHarness();
      try {
        const missing = join(tmpdir(), `no-such-workspace-${Date.now()}`);
        expect(() => service.create({ path: missing })).toThrow(WorkspaceDomainError);
        try {
          service.create({ path: missing });
        } catch (error) {
          expect(error).toBeInstanceOf(WorkspaceDomainError);
          expect((error as WorkspaceDomainError).code).toBe(
            WorkspaceErrorCode.PATH_NOT_FOUND,
          );
        }
      } finally {
        cleanup();
      }
    });

    it('refuses a symlink to an already registered path with WORKSPACE_PATH_ALREADY_ADDED', () => {
      const root = mkdtempSync(join(tmpdir(), 'ws-dup-'));
      const { service, cleanup } = createHarness();
      try {
        const target = join(root, 'repo');
        mkdirSync(target);
        service.create({ path: target });

        const link = join(root, 'link');
        symlinkSync(target, link, 'dir');
        try {
          service.create({ path: link });
        } catch (error) {
          expect(error).toBeInstanceOf(WorkspaceDomainError);
          expect((error as WorkspaceDomainError).code).toBe(
            WorkspaceErrorCode.PATH_ALREADY_ADDED,
          );
          return;
        }
        throw new Error('expected duplicate path error');
      } finally {
        cleanup();
        rmSync(root, { recursive: true, force: true });
      }
    });
  });

  describe('AC-2 (FR-WS-02, FR-WS-03)', () => {
    it('records git facts and settings for plain folder and git repo', () => {
      const root = mkdtempSync(join(tmpdir(), 'ws-git-'));
      const plain = join(root, 'plain');
      mkdirSync(plain);

      const repo = join(root, 'repo');
      mkdirSync(repo);
      initGitRepo(repo, 'https://secret@github.com/example/seo-agent.git');

      const { service, cleanup } = createHarness();
      try {
        const plainWs = service.create({ path: plain });
        expect(plainWs.git).toBe(false);
        expect(plainWs.gitOrigin).toBeNull();
        expect(plainWs.name).toBe('plain');
        expect(plainWs.publishBranch).toBe('');
        expect(plainWs.buildCommand).toBe('');

        const gitWs = service.create({ path: repo });
        expect(gitWs.git).toBe(true);
        expect(gitWs.gitBranch).toBe('main');
        expect(gitWs.publishBranch).toBe('main');
        expect(gitWs.gitOrigin).toBe('https://github.com/example/seo-agent.git');
      } finally {
        cleanup();
        rmSync(root, { recursive: true, force: true });
      }
    });
  });

  describe('AC-3 (FR-WS-04)', () => {
    it('pauses, resumes and archives instances; refuses resuming archived', () => {
      const root = mkdtempSync(join(tmpdir(), 'ws-state-'));
      mkdirSync(join(root, 'ws'));
      const path = join(root, 'ws');
      const { service, instances, cleanup } = createHarness();
      try {
        const ws = service.create({ path });

        service.pause(ws.id);
        expect(instances.pauseInstancesForWorkspace).toHaveBeenCalledWith(ws.id);

        service.resume(ws.id);
        expect(instances.resumeInstancesForWorkspace).toHaveBeenCalledWith(ws.id);

        service.archive(ws.id);
        expect(instances.archiveInstancesForWorkspace).toHaveBeenCalledWith(ws.id);

        try {
          service.resume(ws.id);
        } catch (error) {
          expect(error).toBeInstanceOf(WorkspaceDomainError);
          expect((error as WorkspaceDomainError).code).toBe(
            WorkspaceErrorCode.ARCHIVED,
          );
          return;
        }
        throw new Error('expected archived resume refusal');
      } finally {
        cleanup();
        rmSync(root, { recursive: true, force: true });
      }
    });
  });
});