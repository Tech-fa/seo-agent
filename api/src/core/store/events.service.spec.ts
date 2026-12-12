import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventsService } from './events.service';
import { SqliteStore } from './sqlite-store';

describe('EventsService (NFR-OBS-01)', () => {
  let dbPath: string;
  let sqlite: SqliteStore;
  let events: EventsService;

  beforeEach(() => {
    const dir = mkdtempSync(join(tmpdir(), 'events-store-'));
    dbPath = join(dir, 'store.sqlite');
    sqlite = new SqliteStore(dbPath);
    events = new EventsService();
    events.attachForTests(sqlite);
  });

  afterEach(() => {
    sqlite.close();
    rmSync(dbPath, { force: true });
  });

  it('AC-4: lists events for one instance and type in time order', () => {
    events.record(
      { workspaceId: 'ws-1', instanceId: 'ins-a' },
      'tool_call',
      { tool: 'read' },
    );
    events.record(
      { workspaceId: 'ws-1', instanceId: 'ins-b' },
      'tool_call',
      { tool: 'write' },
    );
    events.record(
      { workspaceId: 'ws-1', instanceId: 'ins-a' },
      'pass',
      { task: 'discover' },
    );
    events.record(
      { workspaceId: 'ws-1', instanceId: 'ins-a' },
      'tool_call',
      { tool: 'git' },
    );

    const listed = events.list({
      instanceId: 'ins-a',
      type: 'tool_call',
    });

    expect(listed).toHaveLength(2);
    expect(listed[0]?.data).toEqual({ tool: 'read' });
    expect(listed[1]?.data).toEqual({ tool: 'git' });
    expect(
      listed[0]!.recordedAt <= listed[1]!.recordedAt,
    ).toBe(true);
    for (const row of listed) {
      expect(row.instanceId).toBe('ins-a');
      expect(row.type).toBe('tool_call');
    }
  });
});