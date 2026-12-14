import { evaluateTaskEligibility } from '../loop/eligibility';
import type { TaskRecord } from '../tasks/task.types';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import { ChangesService } from './changes.service';
import { CHANGES_COLLECTION } from './change.types';

function task(id: string, targets: string[]): TaskRecord {
  return {
    id,
    kind: 'test-pack',
    name: id,
    instructions: 'x',
    enabled: true,
    version: 1,
    seedVersion: 1,
    editedByYou: false,
    limits: { targets },
    allowedTools: ['test-pack.echo'],
  };
}

describe('change target locks (AC-2)', () => {
  let store: StoreService;
  let changes: ChangesService;

  beforeEach(() => {
    store = new StoreService();
    store.attachForTests(new SqliteStore(':memory:'));
    changes = new ChangesService();
    changes.attachForTests({ store });
  });

  it('blocks tasks whose limits.targets overlap an open change', async () => {
    const target = 'https://example.com/page-a';
    store.put(CHANGES_COLLECTION, {
      id: 'chg01',
      workspaceId: 'ws-1',
      instanceId: 'ins-1',
      kindId: 'test-pack',
      changeKind: 'noop-change',
      files: ['a.md'],
      targets: [target],
      commitSha: 'abc',
      message: 'msg',
      pushed: true,
      state: 'observing',
      recordedAt: new Date().toISOString(),
    });

    const result = evaluateTaskEligibility(task('test-pack.t1', [target]), {
      store,
      instanceId: 'ins-2',
      workspaceId: 'ws-1',
      knownTools: new Set(['test-pack.echo']),
      budgetLimit: () => null,
      budgetLeft: () => 1,
      isTargetLocked: (t) =>
        changes.isTargetLockedForTask('ws-1', t),
      packRules: [],
    });

    expect(result.eligible).toBe(false);
    expect(result.reason).toBe('target_locked');
  });
});