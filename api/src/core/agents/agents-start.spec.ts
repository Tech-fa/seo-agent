import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import seoPack from '../../agents/seo';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import { AgentsService } from './agents.service';
import { AGENT_KINDS_COLLECTION } from './seed-sync';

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
});
