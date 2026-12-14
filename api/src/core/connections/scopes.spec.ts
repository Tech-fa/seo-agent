import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineAgentPack } from '../sdk/define-agent-pack';
import { AgentsService } from '../agents/agents.service';
import { EventsService } from '../store/events.service';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { InstancesService } from '../instances/instances.service';
import type { IInstancesService } from '../instances/instances.service.interface';
import { PLATFORM_GOOGLE_SCOPES } from './platform-scopes';
import { requiredGoogleScopesFromPacks } from './scopes';
import { ConnectionsService } from './connections.service';
import { writeSecrets } from './secrets';

const SCOPE_A = 'https://www.googleapis.com/auth/scope.a';
const SCOPE_C = 'https://www.googleapis.com/auth/scope.c';

function initGitRepo(dir: string): void {
  execFileSync('git', ['init'], { cwd: dir });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: dir });
  writeFileSync(join(dir, 'README.md'), 'hi');
  execFileSync('git', ['add', 'README.md'], { cwd: dir });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: dir });
  execFileSync('git', ['branch', '-M', 'main'], { cwd: dir });
  execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/example/repo.git'], {
    cwd: dir,
  });
}

function packWithScope(scope: string, id: string) {
  return defineAgentPack({
    manifest: {
      id,
      name: id,
      version: '1',
      description: 'test',
      rolePrompt: 'test',
      requires: {
        connections: [{ provider: 'google', scopes: [scope] }],
      },
    },
    settingsSchema: {
      type: 'object',
      properties: { note: { type: 'string', default: 'hello' } },
    },
  });
}

describe('connection scopes (AC-1)', () => {
  it('unions pack scope A with platform scope B; new pack scope C marks reconnect-needed and waits instances', () => {
    const dir = mkdtempSync(join(tmpdir(), 'scopes-ac1-'));
    const appHome = join(dir, 'app-home');
    mkdirSync(appHome);
    const repo = join(dir, 'repo');
    mkdirSync(repo);
    initGitRepo(repo);

    const sqlite = new SqliteStore(join(dir, 'store.sqlite'));
    const store = new StoreService();
    store.attachForTests(sqlite);
    const events = new EventsService();
    events.attachForTests(sqlite);

    const agents = new AgentsService(store);
    agents.registerPackForTests(packWithScope(SCOPE_A, 'pack-a'));

    const instancesPartial: Partial<IInstancesService> = {
      moduleId: 'instances',
    };
    const workspaces = new WorkspacesService(
      store,
      events,
      instancesPartial as IInstancesService,
    );
    workspaces.onModuleInit();

    const connections = new ConnectionsService(
      store,
      agents,
      instancesPartial as IInstancesService,
    );
    connections.configureForTests({ appHome });

    const instances = new InstancesService(
      store,
      events,
      workspaces,
      agents,
      connections,
    );
    Object.assign(instancesPartial, {
      transitionState: (id: string, state: import('../instances/instance.types').InstanceState) =>
        instances.transitionState(id, state),
      pauseInstancesForWorkspace: (id: string) =>
        instances.pauseInstancesForWorkspace(id),
      resumeInstancesForWorkspace: (id: string) =>
        instances.resumeInstancesForWorkspace(id),
      archiveInstancesForWorkspace: (id: string) =>
        instances.archiveInstancesForWorkspace(id),
    });

    try {
      const enabled = agents.listEnabledPacks();
      const required = requiredGoogleScopesFromPacks(enabled);
      expect(required).toEqual(
        expect.arrayContaining([SCOPE_A, ...PLATFORM_GOOGLE_SCOPES]),
      );
      expect(required).toHaveLength(2);

      writeSecrets(appHome, {
        google: {
          clientId: 'cid',
          clientSecret: 'csecret',
          refreshToken: 'rtok',
        },
      });
      store.put('connections', {
        id: 'google',
        provider: 'google',
        status: 'connected',
        grantedScopes: required,
        connectedAt: new Date().toISOString(),
      });

      const ws = workspaces.create({ path: repo });
      const instance = instances.create({
        workspaceId: ws.id,
        kindId: 'pack-a',
      });
      expect(instance.state).toEqual({ status: 'idle' });

      agents.registerPackForTests(packWithScope(SCOPE_C, 'pack-c'));
      connections.refreshScopeState();

      const listed = connections.listConnections();
      expect(listed[0]?.status).toBe('reconnect_needed');

      const updated = instances.get(instance.id);
      expect(updated?.state).toEqual({
        status: 'waiting',
        reason: 'reconnect',
        detail:
          'Reconnect your Google account for the scopes your packs need',
      });
    } finally {
      sqlite.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});