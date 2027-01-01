import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import { EventsService } from '../store/events.service';
import { AgentsService } from '../agents/agents.service';
import { ApprovalsService } from '../approvals/approvals.service';
import { ViewsService } from '../views/views.service';
import { InstanceStreamService } from '../agent-session/instance-stream.service';
import { CHANGE_REVERT_ACTION_TYPE } from '../approvals/platform-action-types';
import { APPROVALS_COLLECTION } from '../approvals/approval.types';
import { VIEWS_COLLECTION } from '../agents/seed-sync';
import { WORKSPACES_COLLECTION } from '../workspaces/workspace.types';
import { INSTANCES_COLLECTION } from '../instances/instance.types';
import { GitService } from '../git/git.service';
import type { PackEvaluator } from '../sdk/evaluator';
import { defineAgentPack } from '../sdk';
import { ChangesService } from './changes.service';

function lifecyclePack(evaluator: PackEvaluator) {
  return defineAgentPack({
    manifest: {
      id: 'life-pack',
      name: 'Life',
      version: '1',
      description: 'd',
      rolePrompt: 'r',
      requires: {},
    },
    evaluators: [evaluator],
  });
}

describe('change lifecycle (AC-1, AC-3, AC-4)', () => {
  let store: StoreService;
  let agents: AgentsService;
  let events: EventsService;
  let changes: ChangesService;
  let git: { revert: jest.Mock };
  let approvals: ApprovalsService;
  let views: ViewsService;
  let nowMs: number;

  beforeEach(() => {
    nowMs = Date.parse('2026-01-01T00:00:00.000Z');
    const sqlite = new SqliteStore(':memory:');
    store = new StoreService();
    store.attachForTests(sqlite);
    events = new EventsService();
    events.attachForTests(sqlite);
    agents = new AgentsService(store);
    git = { revert: jest.fn().mockResolvedValue({ ok: true, pushed: true }) };
    approvals = new ApprovalsService(
      store,
      events,
      agents,
      {} as never,
      git as never,
    );
    views = new ViewsService(store, agents, new InstanceStreamService());
    changes = new ChangesService();
    changes.attachForTests({
      store,
      agents,
      events,
      git: git as unknown as GitService,
      approvals,
      views,
      nowMs: () => nowMs,
    });

    store.put(WORKSPACES_COLLECTION, {
      id: 'ws-1',
      path: '/tmp/ws',
      realPath: '/tmp/ws',
      publishBranch: 'main',
      buildCommand: 'true',
      gitOrigin: null,
      state: 'active',
      git: true,
      gitBranch: 'main',
      name: 'ws',
      writeLock: null,
    });
    store.put(INSTANCES_COLLECTION, {
      id: 'ins-1',
      workspaceId: 'ws-1',
      kindId: 'life-pack',
      settings: {},
      state: { status: 'idle' },
      profile: {},
      budgetCounters: {},
    });
  });

  it('runs baseline, isLive, window and verdict in order', async () => {
    const calls: string[] = [];
    const windowEnd = '2026-01-01T01:00:00.000Z';
    let liveChecks = 0;
    const pack = lifecyclePack({
      changeKind: 'measure',
      liveCheckIntervalMinutes: 15,
      baseline: async () => {
        calls.push('baseline');
        return { score: 1 };
      },
      isLive: async () => {
        calls.push('isLive');
        liveChecks += 1;
        return liveChecks >= 2;
      },
      window: async () => {
        calls.push('window');
        return {
          startAt: '2026-01-01T00:30:00.000Z',
          endAt: windowEnd,
        };
      },
      verdict: async () => {
        calls.push('verdict');
        return 'keep';
      },
    });
    agents.registerPackForTests(pack);

    await changes.onCommittedChange({
      changeId: 'c1',
      instanceId: 'ins-1',
      workspaceId: 'ws-1',
      kindId: 'life-pack',
      changeKind: 'measure',
      files: ['f.txt'],
      targets: ['https://x.test'],
      commitSha: 'sha1',
      message: 'test',
      pushed: true,
    });
    expect(calls).toEqual(['baseline', 'isLive']);

    nowMs += 15 * 60 * 1000;
    await changes.runLifecycleForChange('c1');
    expect(calls).toEqual(['baseline', 'isLive', 'isLive', 'window', 'window']);

    nowMs = Date.parse(windowEnd) + 1;
    await changes.runLifecycleForChange('c1');
    expect(calls.indexOf('baseline')).toBe(0);
    expect(calls.indexOf('verdict')).toBe(calls.length - 1);
    expect(calls.filter((c) => c === 'isLive').length).toBeGreaterThanOrEqual(2);
    expect(calls.filter((c) => c === 'window').length).toBeGreaterThanOrEqual(2);

    const row = changes.listChanges('ws-1')[0];
    expect(row.baseline).toEqual({ score: 1 });
    expect(row.verdict).toBe('keep');
    expect(row.verdictAt).toBe(new Date(nowMs).toISOString());
    expect(row.state).toBe('complete');
  });

  it('tells the evaluator when the change went live, each time it asks for the window', async () => {
    const liveTimes: (string | undefined)[] = [];
    agents.registerPackForTests(
      lifecyclePack({
        changeKind: 'measure',
        baseline: async () => ({}),
        isLive: async () => true,
        window: async ({ change }) => {
          liveTimes.push(change.liveAt);
          return { startAt: '2026-01-02T00:00:00.000Z', endAt: '2026-01-03T00:00:00.000Z' };
        },
        verdict: async () => 'keep',
      }),
    );

    await changes.onCommittedChange({
      changeId: 'c1',
      instanceId: 'ins-1',
      workspaceId: 'ws-1',
      kindId: 'life-pack',
      changeKind: 'measure',
      files: [],
      targets: [],
      commitSha: 'sha1',
      message: 'test',
      pushed: true,
    });

    expect(liveTimes).toEqual(['2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z']);
  });

  it('reverts automatically when mode is auto (AC-3)', async () => {
    const pack = lifecyclePack({
      changeKind: 'lose',
      liveCheckIntervalMinutes: 0,
      liveTimeoutHours: 1,
      baseline: async () => ({}),
      isLive: async () => true,
      window: async () => {
        const now = new Date(nowMs).toISOString();
        return { startAt: now, endAt: now };
      },
      verdict: async () => 'revert',
    });
    agents.registerPackForTests(pack);

    await changes.onCommittedChange({
      changeId: 'c2',
      instanceId: 'ins-1',
      workspaceId: 'ws-1',
      kindId: 'life-pack',
      changeKind: 'lose',
      files: ['f.txt'],
      targets: [],
      commitSha: 'sha2',
      message: 'lose',
      pushed: true,
    });

    expect(git.revert).toHaveBeenCalledTimes(1);
    expect(git.revert.mock.calls[0][0].commitSha).toBe('sha2');
  });

  it('creates an approval instead of revert when mode is approve (AC-3)', async () => {
    store.patch(INSTANCES_COLLECTION, 'ins-1', {
      settings: {
        approvalModes: { [CHANGE_REVERT_ACTION_TYPE]: 'approve' },
      },
    });

    const pack = lifecyclePack({
      changeKind: 'lose-approve',
      liveCheckIntervalMinutes: 0,
      baseline: async () => ({}),
      isLive: async () => true,
      window: async () => {
        const now = new Date(nowMs).toISOString();
        return { startAt: now, endAt: now };
      },
      verdict: async () => 'revert',
    });
    agents.registerPackForTests(pack);

    await changes.onCommittedChange({
      changeId: 'c3',
      instanceId: 'ins-1',
      workspaceId: 'ws-1',
      kindId: 'life-pack',
      changeKind: 'lose-approve',
      files: [],
      targets: [],
      commitSha: 'sha3',
      message: 'approve revert',
      pushed: true,
    });
    await changes.runLifecycleForChange('c3');

    expect(git.revert).not.toHaveBeenCalled();
    const pending = store.find(APPROVALS_COLLECTION, {
      filters: [{ path: 'status', op: 'eq', value: 'pending' }],
    });
    expect(pending).toHaveLength(1);
    expect(pending[0].actionType).toBe(CHANGE_REVERT_ACTION_TYPE);
  });

  it('stores evidence and creates a before-and-after view (AC-4)', async () => {
    const pack = lifecyclePack({
      changeKind: 'evidence',
      liveCheckIntervalMinutes: 0,
      baseline: async () => ({ before: true }),
      isLive: async () => true,
      window: async () => {
        const now = new Date(nowMs).toISOString();
        return { startAt: now, endAt: now };
      },
      verdict: async () => ({
        verdict: 'keep',
        evidence: {
          before: { clicks: 1 },
          after: { clicks: 2 },
          summary: 'Improved',
        },
      }),
    });
    agents.registerPackForTests(pack);

    await changes.onCommittedChange({
      changeId: 'c4',
      instanceId: 'ins-1',
      workspaceId: 'ws-1',
      kindId: 'life-pack',
      changeKind: 'evidence',
      files: [],
      targets: [],
      commitSha: 'sha4',
      message: 'evidence run',
      pushed: true,
    });
    await changes.runLifecycleForChange('c4');

    const change = changes.listChanges('ws-1')[0];
    expect(change.evidence?.after).toEqual({ clicks: 2 });
    expect(change.evidenceViewId).toBe('change-c4');

    const view = store.get(VIEWS_COLLECTION, 'change-c4');
    expect(view).toBeTruthy();
    const widgets =
      (view?.body as { widgets?: { type: string }[] })?.widgets ?? [];
    expect(widgets[0]?.type).toBe('beforeAfter');
  });
});