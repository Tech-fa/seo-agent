import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { rmSync } from 'node:fs';
import { createSqliteStore } from '../store/store-connection';
import { StoreService } from '../store/store.service';
import { AgentsService } from '../agents/agents.service';
import { InstanceStreamService } from '../agent-session/instance-stream.service';
import { testPack } from '../../../test/packs/test-pack';
import { ViewsService } from './views.service';
import type { PackViewableCollectionContext } from '../sdk/pack-types';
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

  describe('a field that nothing records', () => {
    let asked: PackViewableCollectionContext[];
    let unmeasured: string[];

    beforeEach(() => {
      asked = [];
      unmeasured = ['amount'];
      const agents = new AgentsService(store);
      agents.registerPackForTests({
        ...testPack,
        viewableCollections: [
          {
            name: 'items',
            unmeasuredFields: (ctx: PackViewableCollectionContext) => {
              asked.push(ctx);
              return unmeasured;
            },
          },
        ],
      });
      views = new ViewsService(store, agents, new InstanceStreamService());
      store.put('test_pack_items', {
        id: 'a4',
        workspaceId: 'ws-1',
        instanceId: 'inst-a',
        day: '2026-01-03',
        amount: 0,
        other: 0,
      });
    });

    it('reads "not measured" instead of zero in a table, in the same order', () => {
      const rows = views.runQuery(instanceA, {
        collection: 'test_pack_items',
        sort: [{ path: 'amount', direction: 'desc' }],
      });
      expect(rows.map((row) => row.amount)).toEqual([10, 7, 5, 'not measured']);
      expect(rows[3]).toMatchObject({ other: 0 });
      expect(rows[0]).not.toHaveProperty('other');
      expect(asked).toEqual([
        expect.objectContaining({ workspaceId: 'ws-1', instanceId: 'inst-a' }),
      ]);
    });

    it.each(['sum', 'avg', 'weightedAvg'] as const)(
      'reads "not measured" instead of zero in a %s',
      (op) => {
        const rows = views.runQuery(instanceA, {
          collection: 'test_pack_items',
          groupBy: 'day',
          metrics: [
            { op, field: 'amount', weightField: 'amount', as: 'value' },
            { op, field: 'other', weightField: 'other', as: 'other' },
            { op: 'count', as: 'count' },
          ],
          sort: [{ path: 'day', direction: 'asc' }],
        });
        expect(rows[0]!.value).toBeGreaterThan(0);
        expect(rows[2]).toEqual({
          day: '2026-01-03',
          value: 'not measured',
          other: 0,
          count: 1,
        });
      },
    );

    it('sorts and cuts groups by their real figures', () => {
      const rows = views.runQuery(instanceA, {
        collection: 'test_pack_items',
        groupBy: 'day',
        metrics: [{ op: 'sum', field: 'amount' }],
        sort: [{ path: 'sum', direction: 'desc' }],
        limit: 2,
      });
      expect(rows.map((row) => row.sum)).toEqual([15, 7]);
    });

    it('does not invent the field on a row that has none', () => {
      store.put('test_pack_items', {
        id: 'a5',
        workspaceId: 'ws-1',
        instanceId: 'inst-a',
      });
      const rows = views.runQuery(instanceA, { collection: 'test_pack_items' });
      expect(rows.find((row) => row.id === 'a5')).not.toHaveProperty('amount');
    });

    it('keeps zeros once the field is recorded', () => {
      unmeasured = [];
      const rows = views.runQuery(instanceA, { collection: 'test_pack_items' });
      expect(rows.find((row) => row.id === 'a4')).toMatchObject({ amount: 0 });
    });
  });
});