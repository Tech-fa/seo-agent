import { unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import seoPack from '../../agents/seo';
import { AgentsService } from '../agents/agents.service';
import { createApprovalsTools } from '../approvals/approvals-tools';
import { createBrowserTools } from '../browser/browser-tools';
import { createMailTools } from '../mail/mail-tools';
import { createSqliteStore } from '../store/store-connection';
import { StoreService } from '../store/store.service';
import { createBuiltinTools } from '../tools/builtin-tools';
import { createGitTools } from '../tools/git-tools';
import { knownToolNamesForKind, taskIsUnavailable } from './task.tools';
import { PLATFORM_TASK_TOOL_NAMES, TASKS_COLLECTION, type TaskRecord } from './task.types';

describe('task tool availability', () => {
  it('PLATFORM_TASK_TOOL_NAMES covers every platform tool except task.choose', () => {
    // The factories only build tool objects; their deps are used by handlers.
    const deps = {} as never;
    const registered = [
      ...createBuiltinTools(deps),
      ...createGitTools(deps),
      ...createApprovalsTools(deps),
      ...createBrowserTools(deps),
      ...createMailTools(deps),
    ]
      .map((tool) => tool.name)
      .filter((name) => name !== 'task.choose');

    expect([...PLATFORM_TASK_TOOL_NAMES].sort()).toEqual([...new Set(registered)].sort());
  });

  describe('seo seed tasks', () => {
    let dbPath: string;
    let store: StoreService;

    beforeEach(() => {
      dbPath = join(tmpdir(), `task-tools-${Date.now()}-${Math.random()}.sqlite`);
      store = new StoreService();
      store.attachForTests(createSqliteStore(dbPath));
    });

    afterEach(() => {
      try {
        unlinkSync(dbPath);
      } catch {
        // ignore
      }
    });

    it('are stored with tool names that exist, so none shows as unavailable', () => {
      const agents = new AgentsService(store);
      agents.registerPackForTests(seoPack);
      const known = knownToolNamesForKind(agents, 'seo');

      const tasks = store.find(TASKS_COLLECTION) as unknown as TaskRecord[];
      expect(tasks.length).toBeGreaterThan(0);
      const unknown = tasks.flatMap((task) =>
        (task.allowedTools ?? []).filter((name) => !known.has(name)).map((name) => `${task.id}: ${name}`),
      );
      expect(unknown).toEqual([]);
      expect(tasks.filter((task) => taskIsUnavailable(task, known)).map((task) => task.id)).toEqual([]);
    });
  });
});
