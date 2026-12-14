import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { rmSync } from 'node:fs';
import { createSqliteStore } from '../store/store-connection';
import { StoreService } from '../store/store.service';
import { AgentsService } from '../agents/agents.service';
import { InstanceStreamService } from '../agent-session/instance-stream.service';
import { testPack } from '../../../test/packs/test-pack';
import { ViewsService } from './views.service';
import type { InstanceRecord } from '../instances/instance.types';

describe('views query executor (AC-2)', () => {
  let dir: string;
  let store: StoreService;
  let views: ViewsService;

  const instanceA: InstanceRecord = {
    id: 'inst-a',
    workspaceId: 'ws-1',
    kindId: 'test-pack',
    settings: {},
    state: { status: 'idle' },
    profile: {},
    budgetCounters: {},
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  } as InstanceRecord;

  const instanceB: InstanceRecord = {
    ...instanceA,
    id: 'inst-b',
  };

  beforeEach(() => {
    dir = join(tmpdir(), `views-query-${Date.now()}`);
    const backend = createSqliteStore(join(dir, 'store.sqlite'));
    store = new StoreService();
    store.attachForTests(backend);

    const agents = new AgentsService(store);
    agents.registerPackForTests(testPack);
    views = new ViewsService(store, agents, new InstanceStreamService());

    store.put('test_pack_items', {
      id: 'a1',
      workspaceId: 'ws-1',
      instanceId: 'inst-a',
      day: '2026-01-01',
      amount: 10,
    });
    store.put('test_pack_items', {
      id: 'a2',
      workspaceId: 'ws-1',
      instanceId: 'inst-a',
      day: '2026-01-01',
      amount: 5,
    });
    store.put('test_pack_items', {
      id: 'a3',
      workspaceId: 'ws-1',
      instanceId: 'inst-a',
      day: '2026-01-02',
      amount: 7,
    });
    store.put('test_pack_items', {
      id: 'b1',
      workspaceId: 'ws-1',
      instanceId: 'inst-b',
      day: '2026-01-01',
      amount: 100,
    });
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('sums line series for one instance only', () => {
    const rows = views.runQuery(instanceA, {
      collection: 'test_pack_items',
      groupBy: 'day',
      metrics: [{ op: 'sum', field: 'amount', as: 'total' }],
      sort: [{ path: 'day', direction: 'asc' }],
    });

    expect(rows).toEqual([
      { day: '2026-01-01', total: 15 },
      { day: '2026-01-02', total: 7 },
    ]);
  });
});