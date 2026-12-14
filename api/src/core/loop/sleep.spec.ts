import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { IAgentSessionService } from '../agent-session/agent-session.service.interface';
import type { InstanceRecord } from '../instances/instance.types';
import { EventsService } from '../store/events.service';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import { PassContextStore } from '../tools/pass-context.store';
import { RUNS_COLLECTION } from '../tools/builtin-tools';
import type { IToolsService } from '../tools/tools.service.interface';
import { WriteLock } from '../workspaces/write-lock';
import {
  detectSleepWake,
  interruptPassesOnSleepWake,
  SLEEP_GAP_MS,
} from './sleep-wake';
import { pickInstancesToStart } from './scheduler';
import type { InstanceLoopMeta } from './loop.types';

describe('sleep wake (AC-2)', () => {
  it('detects a gap longer than two minutes', () => {
    const t0 = 1_000_000;
    expect(detectSleepWake(null, t0)).toBe(false);
    expect(detectSleepWake(t0, t0 + SLEEP_GAP_MS)).toBe(false);
    expect(detectSleepWake(t0, t0 + SLEEP_GAP_MS + 1)).toBe(true);
    expect(detectSleepWake(t0, t0 + 10 * 60_000)).toBe(true);
  });

  it('fails the pass as interrupted and allows the loop to continue', async () => {
    const temp = mkdtempSync(join(tmpdir(), 'sleep-wake-'));
    const sqlite = new SqliteStore(join(temp, 'store.sqlite'));
    const store = new StoreService();
    store.attachForTests(sqlite);
    const events = new EventsService();
    events.attachForTests(sqlite);

    const instance: InstanceRecord = {
      id: 'inst-1',
      workspaceId: 'ws-1',
      kindId: 'test-pack',
      settings: {},
      state: { status: 'running', taskId: 'test-pack.sample' },
      profile: {},
      budgetCounters: {},
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };

    const instances = {
      moduleId: 'instances' as const,
      get: (id: string) => (id === instance.id ? instance : null),
      list: () => [instance],
      transitionState: (id: string, state: InstanceRecord['state']) => {
        if (id === instance.id) {
          instance.state = state;
        }
      },
    };

    const runId = 'run-active';
    store.put(RUNS_COLLECTION, {
      id: runId,
      workspaceId: instance.workspaceId,
      instanceId: instance.id,
      startedAt: '2026-01-01T00:00:00.000Z',
      taskId: 'test-pack.sample',
    });
    store.put('workspaces', {
      id: 'ws-1',
      path: '/w',
      realPath: '/w',
      state: 'active',
      git: false,
      gitOrigin: null,
      gitBranch: null,
      name: 'w',
      publishBranch: 'main',
      buildCommand: '',
      writeLock: { holderRunId: runId, heartbeatAt: '2026-01-01T00:00:00.000Z' },
    });

    const activePasses = new Set<string>([instance.id]);
    const workspacePasses = new Map<string, string>([[instance.workspaceId, runId]]);
    const passContext = new PassContextStore();
    passContext.beginChoice(instance.id, runId, ['test-pack.sample']);

    const cancelPrompt = jest.fn(async () => undefined);
    let rechecked = false;
    const session: IAgentSessionService = {
      moduleId: 'agent-session',
      scheduleInstanceSession: jest.fn(),
      closeInstanceSession: jest.fn(),
      prompt: jest.fn(),
      cancelPrompt,
      isPromptInProgress: jest.fn(),
      getActiveRunId: jest.fn(),
      registerPromptSettledListener: jest.fn(),
      recheckSessionsAfterWake: jest.fn(),
    };

    const tools: Pick<IToolsService, 'endTurn'> = {
      endTurn: jest.fn(),
    };

    const writeLock = new WriteLock(store);
    const nowMs = () => Date.parse('2026-01-01T00:10:00.000Z');

    await interruptPassesOnSleepWake({
      store,
      instances,
      sessions: session,
      tools: tools as IToolsService,
      passContext,
      writeLock,
      activePassInstanceIds: activePasses,
      workspacePassRunId: (workspaceId) => workspacePasses.get(workspaceId),
      clearWorkspacePass: (workspaceId, rid) => {
        if (workspacePasses.get(workspaceId) === rid) {
          workspacePasses.delete(workspaceId);
        }
      },
      removeActivePass: (instanceId) => {
        activePasses.delete(instanceId);
      },
      nowMs,
      recheckSessions: () => {
        rechecked = true;
      },
    });

    const run = store.get(RUNS_COLLECTION, runId);
    expect(run?.outcome).toBe('failed');
    expect(run?.failureReason).toBe('interrupted');
    expect(run?.endedAt).toBeTruthy();
    expect(instance.state).toEqual({ status: 'idle' });
    expect(activePasses.size).toBe(0);
    expect(cancelPrompt).toHaveBeenCalledWith(instance.id);
    expect(rechecked).toBe(true);

    const loopMeta: InstanceLoopMeta = { passIntervalMinutes: 0 };
    const picks = pickInstancesToStart({
      listInstances: () => [{ ...instance, state: { status: 'idle' } }],
      getWorkspace: () => ({
        id: 'ws-1',
        path: '/w',
        realPath: '/w',
        state: 'active',
        git: false,
        gitOrigin: null,
        gitBranch: null,
        name: 'w',
        publishBranch: 'main',
        buildCommand: '',
        writeLock: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      }),
      getLoopMeta: () => loopMeta,
      isKindEnabled: () => true,
      isWriteLockFree: () => true,
      hasWorkspaceActivePass: () => false,
      activePassCount: () => 0,
      maxConcurrentPasses: 1,
      nowMs: () => Date.parse('2026-01-01T00:10:30.000Z'),
    });
    expect(picks.map((row) => row.instance.id)).toContain(instance.id);

    sqlite.close();
    rmSync(temp, { recursive: true, force: true });
  });
});