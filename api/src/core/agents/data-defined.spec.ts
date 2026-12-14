import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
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

function createAgents(): { agents: AgentsService; cleanup: () => void } {
  const temp = mkdtempSync(join(tmpdir(), 'data-defined-'));
  const sqlite = new SqliteStore(join(temp, 'store.sqlite'));
  const store = new StoreService();
  store.attachForTests(sqlite);
  const agents = new AgentsService(store);
  agents.registerPackForTests(testPack);
  return {
    agents,
    cleanup: () => rmSync(temp, { recursive: true, force: true }),
  };
}

describe('data-defined (AC-1)', () => {
  it('refuses unknown tools and accepts a valid kind in GET /api/agents', () => {
    const { agents, cleanup } = createAgents();

    expect(() =>
      agents.createDataDefined({
        id: 'bad-tools',
        name: 'Bad',
        description: '',
        rolePrompt: 'Role',
        tasks: [
          {
            slug: 'one',
            name: 'One',
            instructions: 'Do it',
            allowedTools: ['does.not.exist'],
          },
        ],
      }),
    ).toThrow(
      expect.objectContaining({
        code: DataDefinedErrorCode.UNKNOWN_TOOL,
        message: expect.stringContaining('does.not.exist'),
      } satisfies Partial<DataDefinedDomainError>),
    );

    agents.createDataDefined({
      id: 'helper',
      name: 'Helper',
      description: 'Helps',
      rolePrompt: 'You help.',
      requires: { git: true },
      tasks: [
        {
          slug: 'work',
          name: 'Work',
          instructions: 'Work',
          allowedTools: ['git.propose', 'profile.read'],
        },
      ],
    });

    const kinds = agents.listKinds();
    expect(kinds.some((k) => k.id === 'helper' && k.source === 'data')).toBe(
      true,
    );
    expect(agents.getRegistered('helper')?.manifest.rolePrompt).toBe(
      'You help.',
    );

    cleanup();
  });
});