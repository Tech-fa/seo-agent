import { buildPassPrompt } from './prompt-builder';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import type { TaskRecord } from '../tasks/task.types';
import { RUNS_COLLECTION } from '../tools/builtin-tools';

describe('prompt-builder (AC-3)', () => {
  it('matches snapshot with role, tasks, neighbour runs, and pack section', async () => {
    const sqlite = new SqliteStore(':memory:');
    const store = new StoreService();
    store.attachForTests(sqlite);

    const instanceId = 'instance-a';
    const neighbourId = 'instance-b';

    store.put(RUNS_COLLECTION, {
      id: 'run-1',
      instanceId: neighbourId,
      workspaceId: 'ws-1',
      taskId: 'test-pack.sample_task',
      summary: 'First neighbour run',
      outcome: 'done',
      endedAt: '2026-01-01T10:00:00.000Z',
    });
    store.put(RUNS_COLLECTION, {
      id: 'run-2',
      instanceId: neighbourId,
      workspaceId: 'ws-1',
      taskId: 'test-pack.sample_task',
      summary: 'Second neighbour run',
      outcome: 'done',
      endedAt: '2026-01-01T11:00:00.000Z',
    });

    const eligible: TaskRecord[] = [
      {
        id: 'test-pack.sample_task',
        kind: 'test-pack',
        name: 'Sample task',
        instructions: 'Do something.',
        enabled: true,
        version: 1,
        seedVersion: 1,
        editedByYou: false,
      },
    ];

    const prompt = await buildPassPrompt({
      rolePrompt: 'You are the test agent used only in automated tests.',
      eligibleTasks: eligible,
      store,
      instanceId,
      providers: [
        {
          id: 'platform.neighbours',
          title: 'Neighbour agents',
          summarize: async () =>
            [
              '### test-pack (instance-b)',
              'Recent runs:',
              '- test-pack.sample_task: First neighbour run (ended 2026-01-01T10:00:00.000Z)',
              '- test-pack.sample_task: Second neighbour run (ended 2026-01-01T11:00:00.000Z)',
            ].join('\n'),
        },
        {
          id: 'test-pack.stats',
          title: 'Test stats',
          summarize: async () => 'stats: ok',
        },
      ],
    });

    expect(prompt.length).toBeLessThanOrEqual(16_000);
    expect(prompt).toMatchSnapshot();
  });
});