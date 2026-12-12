import type { InstanceRecord } from '../instances/instance.types';
import type { WorkspaceRecord } from '../workspaces/workspace.types';
import { pickInstancesToStart } from './scheduler';
import type { InstanceLoopMeta } from './loop.types';

describe('scheduler (AC-1)', () => {
  const tickMs = 30_000;
  const intervalMs = 30 * 60_000;

  const ws1: WorkspaceRecord = {
    id: 'ws-1',
    path: '/w1',
    realPath: '/w1',
    state: 'active',
    git: true,
    gitOrigin: 'https://example.com/a.git',
    gitBranch: 'main',
    name: 'w1',
    publishBranch: 'main',
    buildCommand: '',
    writeLock: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  const ws2: WorkspaceRecord = { ...ws1, id: 'ws-2', name: 'w2' };

  function instance(
    id: string,
    workspaceId: string,
    status: InstanceRecord['state'],
  ): InstanceRecord {
    return {
      id,
      workspaceId,
      kindId: 'test-pack',
      settings: {},
      state: status,
      profile: {},
      budgetCounters: {},
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
  }

  it('paces passes per instance without workspace overlap', () => {
    const instances: InstanceRecord[] = [
      instance('a', 'ws-1', { status: 'idle' }),
      instance('b', 'ws-1', { status: 'idle' }),
      instance('c', 'ws-2', { status: 'idle' }),
      instance('paused', 'ws-1', { status: 'paused', pausedBy: 'user' }),
      instance('waiting', 'ws-2', {
        status: 'waiting',
        reason: 'login',
      }),
    ];

    const loopMeta = new Map<string, InstanceLoopMeta>();
    const runningUntil = new Map<string, number>();
    const workspaceRunning = new Map<string, string>();
    const passLog: { instanceId: string; start: number; end: number; workspaceId: string }[] =
      [];

    let now = Date.parse('2026-01-01T00:00:00.000Z');
    const endAt = now + 2 * 60 * 60_000;

    const deps = () => ({
      listInstances: () => instances,
      getWorkspace: (id: string) =>
        id === 'ws-1' ? ws1 : id === 'ws-2' ? ws2 : null,
      getLoopMeta: (id: string) =>
        loopMeta.get(id) ?? { passIntervalMinutes: 30 },
      isKindEnabled: () => true,
      isWriteLockFree: (workspaceId: string) =>
        !workspaceRunning.has(workspaceId),
      hasWorkspaceActivePass: (workspaceId: string) =>
        workspaceRunning.has(workspaceId),
      activePassCount: () => runningUntil.size,
      maxConcurrentPasses: 2,
      nowMs: () => now,
    });

    while (now <= endAt) {
      for (const [instanceId, ends] of [...runningUntil.entries()]) {
        if (ends <= now) {
          runningUntil.delete(instanceId);
          const row = passLog.find(
            (p) => p.instanceId === instanceId && p.end > now,
          );
          if (row) {
            row.end = now;
            loopMeta.set(instanceId, {
              passIntervalMinutes: 30,
              lastPassEndedAt: new Date(now).toISOString(),
            });
            if (row.workspaceId && workspaceRunning.get(row.workspaceId) === instanceId) {
              workspaceRunning.delete(row.workspaceId);
            }
          }
        }
      }

      for (const pick of pickInstancesToStart(deps())) {
        const passDuration = 60_000;
        const ends = now + passDuration;
        runningUntil.set(pick.instance.id, ends);
        workspaceRunning.set(pick.instance.workspaceId, pick.instance.id);
        passLog.push({
          instanceId: pick.instance.id,
          workspaceId: pick.instance.workspaceId,
          start: now,
          end: ends,
        });
      }

      now += tickMs;
    }

    const tracked = passLog.filter((p) => ['a', 'b', 'c'].includes(p.instanceId));
    for (const id of ['a', 'b', 'c']) {
      const runs = tracked
        .filter((p) => p.instanceId === id)
        .sort((x, y) => x.start - y.start);
      for (let i = 1; i < runs.length; i += 1) {
        expect(runs[i].start - runs[i - 1].end).toBeGreaterThanOrEqual(
          intervalMs - tickMs,
        );
      }
    }

    for (const wsId of ['ws-1', 'ws-2']) {
      const workspacePasses = tracked
        .filter((p) => p.workspaceId === wsId)
        .sort((a, b) => a.start - b.start);
      for (let i = 1; i < workspacePasses.length; i += 1) {
        expect(workspacePasses[i].start).toBeGreaterThanOrEqual(
          workspacePasses[i - 1].end,
        );
      }
    }

    expect(tracked.some((p) => p.instanceId === 'paused')).toBe(false);
    expect(tracked.some((p) => p.instanceId === 'waiting')).toBe(false);
  });
});