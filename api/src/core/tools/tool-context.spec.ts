import { EventsService } from '../store/events.service';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import type { InstanceRecord } from '../instances/instance.types';
import { buildToolContext } from './tool-context';
import { ToolRegistry } from './tool-registry';

function testInstance(id: string): InstanceRecord {
  const now = new Date().toISOString();
  return {
    id,
    workspaceId: 'ws-1',
    kindId: 'test-pack',
    settings: {},
    state: { status: 'idle' },
    profile: {},
    budgetCounters: {},
    createdAt: now,
    updatedAt: now,
  };
}

describe('scoped tool context (AC-3)', () => {
  it('instance A reads only its pack collection documents', async () => {
    const sqlite = new SqliteStore(':memory:');
    const store = new StoreService();
    store.attachForTests(sqlite);
    const events = new EventsService();
    events.attachForTests(sqlite);

    store.put('test_pack_items', {
      id: 'a1',
      workspaceId: 'ws-1',
      instanceId: 'inst-a',
      label: 'from-a',
    });
    store.put('test_pack_items', {
      id: 'b1',
      workspaceId: 'ws-1',
      instanceId: 'inst-b',
      label: 'from-b',
    });

    const registry = new ToolRegistry();
    registry.registerPlatform({
      name: 'store.read',
      description: 'read',
      readOnly: true,
      inputSchema: {
        type: 'object',
        properties: { collection: { type: 'string' } },
        required: ['collection'],
      },
      handler: async (ctx, input) => ({
        documents: ctx.store.find(String(input.collection)),
      }),
    });

    const ctxA = buildToolContext({
      instance: testInstance('inst-a'),
      store,
      events,
      run: null,
    });

    const result = (await registry.call(
      'store.read',
      { collection: 'test_pack_items' },
      ctxA,
      { mode: 'chat', kindId: 'test-pack' },
    )) as { documents: { instanceId?: string }[] };

    expect(result.documents).toHaveLength(1);
    expect(result.documents[0]?.instanceId).toBe('inst-a');
    expect(result.documents.filter((d) => d.instanceId === 'inst-b')).toHaveLength(
      0,
    );
  });
});