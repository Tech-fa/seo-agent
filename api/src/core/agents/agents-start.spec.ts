import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import seoPack from '../../agents/seo';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import { AgentsService } from './agents.service';
import { AgentErrorCode } from './agent.errors';
import { AGENT_KINDS_COLLECTION, persistPackState } from './seed-sync';

// Finds compiled packs only, and tests run on the sources.
const loadPacks = jest.fn();
jest.mock('../../load-agent-packs', () => ({ loadAgentPacksFromDisk: () => loadPacks() }));

describe('agents when the app starts', () => {
  let dir: string;
  let sqlite: SqliteStore;
  let store: StoreService;

  const start = async (pack: unknown): Promise<AgentsService> => {
    loadPacks.mockResolvedValue([pack]);
    const agents = new AgentsService(store);
    await agents.onModuleInit();
    agents.onApplicationBootstrap();
    return agents;
  };
  const refusedPack = { ...seoPack, tools: [{ ...seoPack.tools![0]!, name: 'crawl.run' }] };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'agents-start-'));
    sqlite = new SqliteStore(join(dir, 'store.sqlite'));
    store = new StoreService();
    store.attachForTests(sqlite);
  });

  afterEach(() => {
    sqlite.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('turns the real SEO agent on, without problems', async () => {
    const agents = await start(seoPack);

    expect(agents.listKinds()).toEqual([
      expect.objectContaining({ id: 'seo', enabled: true, problems: [] }),
    ]);
  });

  it('turns an agent on again when only an earlier version was refused', async () => {
    const before = await start(refusedPack);
    expect(before.listKinds()).toEqual([expect.objectContaining({ id: 'seo', enabled: false })]);

    const agents = await start(seoPack);

    expect(agents.listKinds()).toEqual([
      expect.objectContaining({ id: 'seo', enabled: true, problems: [] }),
    ]);
  });

  it('leaves an agent off that the owner turned off', async () => {
    (await start(seoPack)).patchKindEnabled('seo', false);

    const agents = await start(seoPack);

    expect(agents.listKinds()).toEqual([expect.objectContaining({ id: 'seo', enabled: false })]);
  });

  it('leaves it off when a version in between was refused', async () => {
    (await start(seoPack)).patchKindEnabled('seo', false);
    const between = await start(refusedPack);
    expect(between.listKinds()).toEqual([
      expect.objectContaining({ problems: ['tools[0].name must be a valid local name'] }),
    ]);

    const agents = await start(seoPack);

    expect(agents.listKinds()).toEqual([
      expect.objectContaining({ id: 'seo', enabled: false, problems: [] }),
    ]);
  });

  it('turns an agent on again after several starts with a refused version', async () => {
    await start(seoPack);
    await start(refusedPack);
    await start(refusedPack);
    expect(store.get(AGENT_KINDS_COLLECTION, 'code:seo')).toMatchObject({ enabled: false });

    const agents = await start(seoPack);

    expect(agents.listKinds()).toEqual([expect.objectContaining({ id: 'seo', enabled: true })]);
  });

  it('does not turn on an agent that failed validation', async () => {
    const agents = await start(refusedPack);

    expect(() => agents.patchKindEnabled('seo', true)).toThrow(
      expect.objectContaining({ code: AgentErrorCode.KIND_CANNOT_ENABLE }),
    );
    expect(agents.getPackState('seo')).toMatchObject({ enabled: false });
  });

  describe('with an agent created in the app', () => {
    const createHelper = (agents: AgentsService) =>
      agents.createDataDefined({
        id: 'helper',
        name: 'Helper',
        description: '',
        rolePrompt: 'You help.',
        tasks: [{ slug: 'work', name: 'Work', instructions: 'Work', allowedTools: [] }],
      });

    it('turns it off and on again', async () => {
      const agents = await start(seoPack);
      createHelper(agents);

      expect(agents.patchKindEnabled('helper', false)).toMatchObject({ enabled: false });
      expect(agents.patchKindEnabled('helper', true)).toMatchObject({ enabled: true });
    });

    it('leaves it off after a restart, and turns it on again', async () => {
      const before = await start(seoPack);
      createHelper(before);
      before.patchKindEnabled('helper', false);

      const agents = await start(seoPack);

      expect(agents.getPackState('helper')).toMatchObject({ enabled: false });
      expect(agents.patchKindEnabled('helper', true)).toMatchObject({ enabled: true });
    });

    it('stores no extra document for it when it is off', async () => {
      const before = await start(seoPack);
      createHelper(before);
      before.patchKindEnabled('helper', false);

      await start(seoPack);

      expect(store.get(AGENT_KINDS_COLLECTION, 'code:helper')).toBeNull();
    });

    it('leaves it on when an earlier version stored an extra document', async () => {
      createHelper(await start(seoPack));
      persistPackState(store, {
        kindId: 'helper',
        enabled: false,
        version: '1.0.0',
        problems: [],
        manifest: { id: 'helper' },
      });

      const agents = await start(seoPack);

      expect(agents.getPackState('helper')).toMatchObject({ enabled: true });
    });
  });
});
