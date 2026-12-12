import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { unlinkSync } from 'node:fs';
import { createSqliteStore } from '../store/store-connection';
import { StoreService } from '../store/store.service';
import { defineAgentPack } from '../sdk';
import { AgentsService } from './agents.service';
import { TASKS_COLLECTION } from './seed-sync';

function tempDb(): string {
  return join(tmpdir(), `agent-seeds-${Date.now()}-${Math.random()}.sqlite`);
}

const seedPackV1 = defineAgentPack({
  manifest: {
    id: 'seed-test',
    name: 'Seed test',
    version: '1.0.0',
    description: 'Seed upsert tests',
    rolePrompt: 'N/A',
    requires: {},
  },
  seedTasks: [
    {
      slug: 'edited',
      name: 'Edited task',
      instructions: 'Version 1',
      seedVersion: 1,
    },
    {
      slug: 'plain',
      name: 'Plain task',
      instructions: 'Version 1',
      seedVersion: 1,
    },
  ],
});

const seedPackV2 = defineAgentPack({
  ...seedPackV1,
  manifest: { ...seedPackV1.manifest, version: '2.0.0' },
  seedTasks: [
    {
      slug: 'edited',
      name: 'Edited task (pack v2)',
      instructions: 'Version 2 from pack',
      seedVersion: 2,
    },
    {
      slug: 'plain',
      name: 'Plain task (pack v2)',
      instructions: 'Version 2 from pack',
      seedVersion: 2,
    },
  ],
});

describe('seed task upsert (AC-3)', () => {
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

  it('keeps user-edited tasks and upgrades unedited seeds when seedVersion increases', () => {
    const agents = new AgentsService(store);
    agents.registerPackForTests(seedPackV1);

    store.patch(TASKS_COLLECTION, 'seed-test.edited', {
      instructions: 'My custom instructions',
      editedByYou: true,
    });

    agents.registerPackForTests(seedPackV2);

    const edited = store.get(TASKS_COLLECTION, 'seed-test.edited')!;
    expect(edited!.instructions).toBe('My custom instructions');
    expect(edited!.seedVersion).toBe(1);

    const plain = store.get(TASKS_COLLECTION, 'seed-test.plain')!;
    expect(plain!.instructions).toBe('Version 2 from pack');
    expect(plain!.seedVersion).toBe(2);
  });
});