import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { rmSync } from 'node:fs';
import { createSqliteStore } from '../store/store-connection';
import { StoreService } from '../store/store.service';
import { AgentsService } from '../agents/agents.service';
import { InstanceStreamService } from '../agent-session/instance-stream.service';
import { VIEWS_COLLECTION } from '../agents/seed-sync';
import { testPack } from '../../../test/packs/test-pack';
import { ViewsService } from './views.service';
import type { InstanceRecord } from '../instances/instance.types';

describe('views schema and views.write (AC-1)', () => {
  let dir: string;
  let store: StoreService;
  let views: ViewsService;
  let instance: InstanceRecord;

  beforeEach(() => {
    dir = join(tmpdir(), `views-schema-${Date.now()}`);
    const backend = createSqliteStore(join(dir, 'store.sqlite'));
    store = new StoreService();
    store.attachForTests(backend);

    const agents = new AgentsService(store);
    agents.registerPackForTests(testPack);
    views = new ViewsService(store, agents, new InstanceStreamService());

    instance = {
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
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('refuses unknown widget type and unregistered collections, stores a valid view', () => {
    const badType = views.validateWrite(
      {
        title: 'Bad widget',
        widgets: [{ type: 'galaxy', query: { collection: 'runs' } }],
      },
      instance.kindId,
    );
    expect(badType.ok).toBe(false);
    if (!badType.ok) {
      expect(badType.errors.some((e) => e.path.includes('/widgets/0/type'))).toBe(
        true,
      );
    }

    const badCollection = views.validateWrite(
      {
        title: 'Bad collection',
        widgets: [
          {
            type: 'table',
            query: { collection: 'secret_vault' },
          },
        ],
      },
      instance.kindId,
    );
    expect(badCollection.ok).toBe(false);
    if (!badCollection.ok) {
      expect(
        badCollection.errors.some((e) =>
          e.path.includes('/widgets/0/query/collection'),
        ),
      ).toBe(true);
    }

    const good = views.validateWrite(
      {
        id: 'test-pack.live',
        title: 'Live metrics',
        widgets: [
          {
            type: 'line',
            title: 'Items',
            query: {
              collection: 'test_pack_items',
              groupBy: 'day',
              metrics: [{ op: 'sum', field: 'amount', as: 'total' }],
            },
          },
        ],
      },
      instance.kindId,
    );
    expect(good.ok).toBe(true);
    if (!good.ok) {
      return;
    }

    const written = views.writeForInstance(instance, good.value);
    expect(written.id).toBe('test-pack.live');
    const stored = store.get(VIEWS_COLLECTION, 'test-pack.live');
    expect(stored).not.toBeNull();
    expect(stored?.title).toBe('Live metrics');
  });
});