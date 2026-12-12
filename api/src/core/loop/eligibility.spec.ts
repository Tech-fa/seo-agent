import { evaluateEligibility } from './eligibility';
import type { TaskRecord } from '../tasks/task.types';
import type { EligibilityDeps } from './eligibility';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';

function task(id: string, patch: Partial<TaskRecord> = {}): TaskRecord {
  return {
    id,
    kind: 'test-pack',
    name: id,
    instructions: 'x',
    enabled: true,
    version: 1,
    seedVersion: 1,
    editedByYou: false,
    ...patch,
  };
}

describe('eligibility (AC-2)', () => {
  const store = new StoreService();
  beforeAll(() => {
    store.attachForTests(
      new SqliteStore(':memory:'),
    );
  });

  it('marks only the eligible task and records reasons for the other six', () => {
    const baseDeps: Omit<EligibilityDeps, 'packRules'> = {
      store,
      instanceId: 'ins-1',
      workspaceId: 'ws-1',
      knownTools: new Set(['test-pack.echo', 'store.read']),
      budgetLimit: () => ({ period: 'day', limit: 10 }),
      budgetLeft: () => 0,
      isTargetLocked: () => false,
      now: new Date('2026-01-01T12:00:00.000Z'),
    };

    const tasks = [
      task('test-pack.disabled', { enabled: false }),
      task('test-pack.cooldown', {
        limits: { cooldownHours: 24 },
        allowedTools: ['test-pack.echo'],
      }),
      task('test-pack.budget', {
        limits: { budgetKey: 'test-pack.runs', actionType: 'test-pack.noop' },
        allowedTools: ['test-pack.echo'],
      }),
      task('test-pack.locked', { allowedTools: ['test-pack.echo'] }),
      task('test-pack.missing', {
        limits: { requiresData: ['reports'] },
        allowedTools: ['test-pack.echo'],
      }),
      task('test-pack.rule', { allowedTools: ['test-pack.echo'] }),
      task('test-pack.fine', { allowedTools: ['test-pack.echo'] }),
    ];

    store.put('runs', {
      id: 'run-cooldown',
      instanceId: 'ins-1',
      taskId: 'test-pack.cooldown',
      endedAt: '2026-01-01T11:00:00.000Z',
      outcome: 'done',
    });

    const deps: EligibilityDeps = {
      ...baseDeps,
      budgetLeft: (key, period, limit) =>
        key === 'test-pack.runs' ? 0 : limit,
      isTargetLocked: (t) => t.id === 'test-pack.locked',
      packRules: [
        {
          id: 'deny-rule-task',
          description: 'deny one task',
          check: (ctx) => ctx.taskId !== 'test-pack.rule',
        },
      ],
    };

    const results = evaluateEligibility(tasks, deps);
    const eligible = results.filter((r) => r.eligible);
    expect(eligible).toHaveLength(1);
    expect(eligible[0].task.id).toBe('test-pack.fine');

    const byReason = Object.fromEntries(
      results.map((r) => [r.task.id, r.reason]),
    );
    expect(byReason['test-pack.disabled']).toBe('disabled');
    expect(byReason['test-pack.cooldown']).toBe('cooldown');
    expect(byReason['test-pack.budget']).toBe('budget_exceeded');
    expect(byReason['test-pack.locked']).toBe('target_locked');
    expect(byReason['test-pack.missing']).toBe('missing_data');
    expect(byReason['test-pack.rule']).toBe('pack_rule');
    expect(byReason['test-pack.fine']).toBe('eligible');
  });
});