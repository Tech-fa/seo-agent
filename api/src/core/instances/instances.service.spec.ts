import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentsService } from '../agents/agents.service';
import type { IConnectionsService } from '../connections/connections.service.interface';
import { EventsService } from '../store/events.service';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import type { IInstancesService } from './instances.service.interface';
import { InstancesService } from './instances.service';
import { InstanceDomainError, InstanceErrorCode } from './instance.errors';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { testPack } from '../../../test/packs/test-pack';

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

function createHarness(connections: IConnectionsService) {
  const dir = mkdtempSync(join(tmpdir(), 'ins-spec-'));
  const sqlite = new SqliteStore(join(dir, 'store.sqlite'));
  const store = new StoreService();
  store.attachForTests(sqlite);
  const events = new EventsService();
  events.attachForTests(sqlite);

  const agents = new AgentsService(store);
  agents.registerPackForTests(testPack);

  const instancesPartial: Partial<IInstancesService> = {
    moduleId: 'instances',
    pauseInstancesForWorkspace: jest.fn(),
    resumeInstancesForWorkspace: jest.fn(),
    archiveInstancesForWorkspace: jest.fn(),
  };

  const workspaces = new WorkspacesService(
    store,
    events,
    instancesPartial as IInstancesService,
  );
  workspaces.onModuleInit();

  const instances = new InstancesService(
    store,
    events,
    workspaces,
    agents,
    connections,
  );

  Object.assign(instancesPartial, {
    pauseInstancesForWorkspace: (id: string) =>
      instances.pauseInstancesForWorkspace(id),
    resumeInstancesForWorkspace: (id: string) =>
      instances.resumeInstancesForWorkspace(id),
    archiveInstancesForWorkspace: (id: string) =>
      instances.archiveInstancesForWorkspace(id),
  });

  return {
    store,
    events,
    workspaces,
    instances,
    agents,
    cleanup: () => {
      sqlite.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

describe('InstancesService', () => {
  describe('AC-1 (FR-INS-01, FR-INS-02)', () => {
    it('refuses missing git and connection, then creates idle with defaults', () => {
      const root = mkdtempSync(join(tmpdir(), 'ins-ac1-'));
      const plain = join(root, 'plain');
      mkdirSync(plain);

      const repo = join(root, 'repo');
      mkdirSync(repo);
      initGitRepo(repo, 'https://github.com/example/repo.git');

      const allMissingConnections: IConnectionsService = {
        moduleId: 'connections',
        missingConnections: (req) => req,
      };
      const satisfiedConnections: IConnectionsService = {
        moduleId: 'connections',
        missingConnections: () => [],
      };

      const refusedHarness = createHarness(allMissingConnections);
      const okHarness = createHarness(satisfiedConnections);
      try {
        const plainWs = refusedHarness.workspaces.create({ path: plain });
        expect(() =>
          refusedHarness.instances.create({
            workspaceId: plainWs.id,
            kindId: 'test-pack',
          }),
        ).toThrow(InstanceDomainError);
        try {
          refusedHarness.instances.create({
            workspaceId: plainWs.id,
            kindId: 'test-pack',
          });
        } catch (error) {
          expect((error as InstanceDomainError).code).toBe(
            InstanceErrorCode.REQUIREMENTS_NOT_MET,
          );
          expect((error as InstanceDomainError).extra?.missing).toEqual(
            expect.arrayContaining([
              'git repository with a configured origin',
              'connection:google (openid)',
            ]),
          );
        }

        const gitWs = okHarness.workspaces.create({ path: repo });
        const instance = okHarness.instances.create({
          workspaceId: gitWs.id,
          kindId: 'test-pack',
        });
        expect(instance.state).toEqual({ status: 'idle' });
        expect(instance.settings).toEqual({ note: 'hello' });
      } finally {
        refusedHarness.cleanup();
        okHarness.cleanup();
        rmSync(root, { recursive: true, force: true });
      }
    });
  });

  describe('AC-2 (FR-INS-02)', () => {
    it('refuses invalid settings patches with JSON paths', () => {
      const root = mkdtempSync(join(tmpdir(), 'ins-ac2-'));
      const repo = join(root, 'repo');
      mkdirSync(repo);
      initGitRepo(repo, 'https://github.com/example/repo.git');

      const connections: IConnectionsService = {
        moduleId: 'connections',
        missingConnections: () => [],
      };
      const { workspaces, instances, agents, cleanup } = createHarness(connections);
      try {
        agents.registerPackForTests({
          ...testPack,
          settingsSchema: {
            type: 'object',
            properties: {
              note: { type: 'string', default: 'hello' },
              count: { type: 'integer' },
            },
          },
        });

        const ws = workspaces.create({ path: repo });
        const instance = instances.create({
          workspaceId: ws.id,
          kindId: 'test-pack',
        });

        try {
          instances.patchSettings(instance.id, {
            settings: { count: 'not-a-number' },
          });
        } catch (error) {
          expect(error).toBeInstanceOf(InstanceDomainError);
          const issues = (error as InstanceDomainError).extra?.issues as {
            path: string;
          }[];
          expect(issues.some((i) => i.path === '/count')).toBe(true);
        }

        try {
          instances.patchSettings(instance.id, {
            settings: { unknownKey: true },
          });
        } catch (error) {
          expect(error).toBeInstanceOf(InstanceDomainError);
          const issues = (error as InstanceDomainError).extra?.issues as {
            path: string;
          }[];
          expect(issues.some((i) => i.path === '/unknownKey')).toBe(true);
        }
      } finally {
        cleanup();
        rmSync(root, { recursive: true, force: true });
      }
    });
  });
});