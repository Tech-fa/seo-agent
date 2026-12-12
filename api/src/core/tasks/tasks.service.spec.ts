import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { rmSync } from 'node:fs';
import { createSqliteStore } from '../store/store-connection';
import { StoreService } from '../store/store.service';
import { AgentsService } from '../agents/agents.service';
import { TasksService } from './tasks.service';
import { TASK_VERSIONS_COLLECTION } from './task.types';
import { TaskDomainError, TaskErrorCode } from './task.errors';
import { testPack } from '../../../test/packs/test-pack';

describe('TasksService (AC-2)', () => {
  let dir: string;
  let store: StoreService;
  let tasks: TasksService;

  beforeEach(() => {
    dir = join(tmpdir(), `tasks-svc-${Date.now()}`);
    const backend = createSqliteStore(join(dir, 'store.sqlite'));
    store = new StoreService();
    store.attachForTests(backend);

    const agents = new AgentsService(store);
    agents.registerPackForTests(testPack);
    tasks = new TasksService(store, agents);
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('versions edits and refuses invalid name or instructions length', () => {
    const created = tasks.create({
      kind: 'test-pack',
      slug: 'custom',
      name: 'Custom',
      instructions: 'Go',
    });

    tasks.patch(created.id, { instructions: 'Go again' });
    tasks.patch(created.id, { name: 'Custom v3' });

    const latest = tasks.get(created.id)!;
    expect(latest.version).toBe(3);

    const versions = store.find(TASK_VERSIONS_COLLECTION, {
      filters: [{ path: 'taskId', op: 'eq', value: created.id }],
    });
    expect(versions).toHaveLength(2);
    expect((versions[0] as unknown as { version: number }).version).toBe(1);
    expect((versions[1] as unknown as { version: number }).version).toBe(2);

    expect(() =>
      tasks.patch(created.id, { name: '   ' }),
    ).toThrow(TaskDomainError);

    expect(() =>
      tasks.create({
        kind: 'test-pack',
        slug: 'too_long',
        name: 'X',
        instructions: 'x'.repeat(8_001),
      }),
    ).toThrow(TaskDomainError);

    try {
      tasks.patch(created.id, { instructions: 'y'.repeat(8_001) });
    } catch (error) {
      expect(error).toBeInstanceOf(TaskDomainError);
      expect((error as TaskDomainError).code).toBe(TaskErrorCode.VALIDATION);
    }
  });
});