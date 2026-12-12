import { ToolNotAllowedError, ToolRegistry } from './tool-registry';
import { buildToolContext } from './tool-context';
import type { InstanceRecord } from '../instances/instance.types';
import { EventsService } from '../store/events.service';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';

function testInstance(id: string): InstanceRecord {
  const now = new Date().toISOString();
  return {
    id,
    workspaceId: 'ws-1',
    kindId: 'test',
    settings: {},
    state: { status: 'idle' },
    profile: {},
    budgetCounters: {},
    createdAt: now,
    updatedAt: now,
  };
}

describe('ToolRegistry (AC-2)', () => {
  let registry: ToolRegistry;
  let store: StoreService;
  let events: EventsService;

  beforeEach(() => {
    const sqlite = new SqliteStore(':memory:');
    store = new StoreService();
    store.attachForTests(sqlite);
    events = new EventsService();
    events.attachForTests(sqlite);

    registry = new ToolRegistry();
    registry.registerPlatform({
      name: 'run.report',
      description: 'report',
      readOnly: false,
      inputSchema: { type: 'object' },
      handler: async () => ({ ok: true }),
    });
    registry.registerPackTool('test', {
      name: 'echo',
      description: 'echo',
      readOnly: true,
      inputSchema: { type: 'object' },
      handler: async (_ctx, input) => input,
    });
    registry.registerPackTool('test', {
      name: 'write',
      description: 'write',
      readOnly: false,
      inputSchema: { type: 'object' },
      handler: async () => ({ wrote: true }),
    });
  });

  it('allows only task tools plus run.report on a pass; chat allows read-only only', async () => {
    const instance = testInstance('inst-1');
    const ctx = buildToolContext({
      instance,
      store,
      events,
      run: null,
    });

    const passAllowed = new Set(['test.echo', 'run.report']);
    const passAccess = {
      mode: 'pass' as const,
      kindId: 'test',
      allowedNames: passAllowed,
    };

    await expect(
      registry.call('test.echo', { message: 'hi' }, ctx, passAccess),
    ).resolves.toEqual({ message: 'hi' });

    await expect(
      registry.call('run.report', { outcome: 'done' }, ctx, passAccess),
    ).resolves.toEqual({ ok: true });

    await expect(
      registry.call('test.write', {}, ctx, passAccess),
    ).rejects.toThrow(ToolNotAllowedError);

    const chatAccess = {
      mode: 'chat' as const,
      kindId: 'test',
    };

    await expect(
      registry.call('test.echo', { message: 'ok' }, ctx, chatAccess),
    ).resolves.toBeDefined();

    await expect(
      registry.call('test.write', {}, ctx, chatAccess),
    ).rejects.toThrow(ToolNotAllowedError);
  });
});