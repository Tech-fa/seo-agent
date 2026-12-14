import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { testPack } from '../../../test/packs/test-pack';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import { AgentsService } from './agents.service';
import {
  DataDefinedDomainError,
  DataDefinedErrorCode,
} from './data-defined.errors';

function createAgents(): AgentsService {
  const temp = mkdtempSync(join(tmpdir(), 'export-import-'));
  const sqlite = new SqliteStore(join(temp, 'store.sqlite'));
  const store = new StoreService();
  store.attachForTests(sqlite);
  const agents = new AgentsService(store);
  agents.registerPackForTests(testPack);
  return agents;
}

describe('export-import (AC-3)', () => {
  it('exports and imports under a new id and refuses duplicate ids', () => {
    const agents = createAgents();

    agents.createDataDefined({
      id: 'exporter',
      name: 'Exporter',
      description: 'd',
      rolePrompt: 'role',
      requires: { git: true },
      budgets: [{ key: 'runs', period: 'week', default: 3 }],
      actionTypes: [
        { id: 'noop', label: 'Noop', defaultApproval: 'auto' },
      ],
      tasks: [
        {
          slug: 't1',
          name: 'T1',
          instructions: 'Go',
          allowedTools: ['git.propose'],
        },
      ],
    });

    const exported = agents.exportDataDefined('exporter');
    expect(exported.tasks[0]?.allowedTools).toEqual(['git.propose']);

    const imported = agents.importDataDefined(exported, 'exporter-copy');
    expect(imported.id).toBe('exporter-copy');

    expect(agents.getRegistered('exporter-copy')?.manifest.name).toBe(
      'Exporter',
    );

    const reexported = agents.exportDataDefined('exporter-copy');
    expect(reexported.tasks[0]?.name).toBe('T1');
    expect(reexported.budgets[0]?.default).toBe(3);

    expect(() => agents.importDataDefined(exported, 'exporter')).toThrow(
      expect.objectContaining({
        code: DataDefinedErrorCode.KIND_ID_EXISTS,
      }),
    );
  });
});