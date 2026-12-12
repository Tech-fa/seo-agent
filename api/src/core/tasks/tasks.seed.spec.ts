import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { unlinkSync } from 'node:fs';
import { createSqliteStore } from '../store/store-connection';
import { StoreService } from '../store/store.service';
import { AgentsService } from '../agents/agents.service';
import { TASKS_COLLECTION } from './task.types';
import { testPack } from '../../../test/packs/test-pack';

function tempDb(): string {
  return join(tmpdir(), `tasks-seed-${Date.now()}-${Math.random()}.sqlite`);
}

describe('task seed on start (AC-1)', () => {
  let dbPath: string;
  let store: StoreService;

  beforeEach(() => {
    dbPath = tempDb();
    const backend = createSqliteStore(dbPath);
    store = new StoreService();
    store.attachForTests(backend);
  });

  afterEach(() => {
    try {
      unlinkSync(dbPath);
    } catch {
      // ignore
    }
  });

  it('adds test-pack seed tasks once per start with tools and limits', () => {
    const agents = new AgentsService(store);
    agents.registerPackForTests(testPack);
    agents.registerPackForTests(testPack);

    const tasks = store.find(TASKS_COLLECTION);
    expect(tasks).toHaveLength(1);

    const task = tasks[0] as unknown as {
      id: string;
      enabled: boolean;
      allowedTools?: string[];
      limits?: Record<string, unknown>;
    };

    expect(task.id).toBe('test-pack.sample_task');
    expect(task.enabled).toBe(true);
    expect(task.allowedTools).toEqual(['test-pack.echo']);
    expect(task.limits).toEqual({
      cooldownHours: 1,
      budgetKey: 'test-pack.runs',
      actionType: 'test-pack.noop',
    });
  });
});