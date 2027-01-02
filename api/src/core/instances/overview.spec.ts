import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentsService } from '../agents/agents.service';
import { APPROVALS_COLLECTION } from '../approvals/approval.types';
import { CHANGES_COLLECTION } from '../changes/change.types';
import { EventsService } from '../store/events.service';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import { RUNS_COLLECTION } from '../tools/builtin-tools';
import { WorkspacesService } from '../workspaces/workspaces.service';
import type { IInstancesService } from './instances.service.interface';
import { computeNextPassAt, OverviewService } from './overview.service';
import { testPack } from '../../../test/packs/test-pack';

function createHarness() {
  const dir = mkdtempSync(join(tmpdir(), 'overview-spec-'));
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

  const overview = new OverviewService(store, workspaces, agents);

  return {
    store,
    workspaces,
    overview,
    cleanup: () => {
      sqlite.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

describe('overview (AC-1, FR-UI-01)', () => {
  it('aggregates instance state, passes, counts, and headline with trend', async () => {
    const h = createHarness();
    const wsDir = mkdtempSync(join(tmpdir(), 'overview-ws-'));
    const wsId = 'ws-overview';
    h.store.put('workspaces', {
      id: wsId,
      path: wsDir,
      realPath: wsDir,
      state: 'active',
      name: 'Demo',
      publishBranch: 'main',
      buildCommand: '',
      git: true,
      gitOrigin: 'https://github.com/example/ws.git',
      gitBranch: 'main',
      writeLock: null,
    });

    const now = Date.parse('2026-06-01T12:00:00.000Z');
    h.overview.setClockForTests(() => now);

    const idleId = 'inst-idle';
    h.store.put('instances', {
      id: idleId,
      workspaceId: wsId,
      kindId: 'test-pack',
      settings: { note: 'hello' },
      state: { status: 'idle' },
      loop: {
        lastPassEndedAt: '2026-06-01T11:00:00.000Z',
        passIntervalMinutes: 30,
      },
    });

    h.store.put('instances', {
      id: 'inst-running',
      workspaceId: wsId,
      kindId: 'test-pack',
      state: { status: 'running', taskId: 'test-pack.sample_task' },
    });

    h.store.put('instances', {
      id: 'inst-waiting',
      workspaceId: wsId,
      kindId: 'test-pack',
      state: {
        status: 'waiting',
        reason: 'login',
        detail: 'Sign in required',
      },
    });

    h.store.put('instances', {
      id: 'inst-paused',
      workspaceId: wsId,
      kindId: 'test-pack',
      state: { status: 'paused', pausedBy: 'user' },
    });

    h.store.put(RUNS_COLLECTION, {
      id: 'run-1',
      workspaceId: wsId,
      instanceId: idleId,
      taskId: 'test-pack.sample_task',
      outcome: 'done',
      reason: 'picked',
      startedAt: '2026-06-01T10:50:00.000Z',
      endedAt: '2026-06-01T11:00:00.000Z',
    });

    h.store.put(APPROVALS_COLLECTION, {
      id: 'ap-1',
      workspaceId: wsId,
      instanceId: idleId,
      status: 'pending',
      actionType: 'test-pack.noop',
      summary: 'test',
      draft: {},
    });
    h.store.put(APPROVALS_COLLECTION, {
      id: 'ap-maybe-sent',
      workspaceId: wsId,
      instanceId: idleId,
      status: 'maybe_sent',
      actionType: 'mail.send',
      summary: 'test',
      draft: {},
    });

    h.store.put(CHANGES_COLLECTION, {
      id: 'ch-1',
      workspaceId: wsId,
      instanceId: idleId,
      kindId: 'test-pack',
      changeKind: 'noop-change',
      state: 'observing',
      files: ['a.txt'],
      targets: [],
      commitSha: 'abc',
      message: 'change',
      pushed: true,
      recordedAt: '2026-06-01T10:00:00.000Z',
    });

    const result = await h.overview.buildOverview();
    expect(result.workspaces).toHaveLength(1);
    const instances = result.workspaces[0]!.instances;
    expect(instances).toHaveLength(4);

    const idle = instances.find((row) => row.id === idleId)!;
    expect(idle.state.status).toBe('idle');
    expect(idle.lastPass?.outcome).toBe('done');
    expect(idle.nextPassAt).toBe('2026-06-01T11:30:00.000Z');
    expect(idle.pendingApprovals).toBe(2);
    expect(idle.openChanges).toBe(1);
    expect(idle.headline).toEqual({
      label: 'Test headline',
      value: '42',
      trend: 'up',
    });

    const waiting = instances.find((row) => row.id === 'inst-waiting')!;
    expect(waiting.state.status).toBe('waiting');
    if (waiting.state.status === 'waiting') {
      expect(waiting.state.reason).toBe('login');
    }
    expect(waiting.nextPassAt).toBeNull();

    const paused = instances.find((row) => row.id === 'inst-paused')!;
    expect(paused.state.status).toBe('paused');

    rmSync(wsDir, { recursive: true, force: true });
    h.cleanup();
  });
});

describe('computeNextPassAt', () => {
  it('returns null when not idle', () => {
    expect(
      computeNextPassAt(
        { status: 'running', taskId: 't' },
        { passIntervalMinutes: 30 },
        Date.now(),
      ),
    ).toBeNull();
  });
});