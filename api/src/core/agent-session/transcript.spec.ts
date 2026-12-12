import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { StoreService } from '../store/store.service';
import { SqliteStore } from '../store/sqlite-store';
import { TranscriptService } from './transcript.service';

describe('TranscriptService (AC-4)', () => {
  it('stores every update with instance id, run id and time', () => {
    const dir = mkdtempSync(join(tmpdir(), 'transcript-'));
    const sqlite = new SqliteStore(join(dir, 'store.sqlite'));
    const store = new StoreService();
    store.attachForTests(sqlite);
    const transcripts = new TranscriptService(store);

    const updates = [
      { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'a' } },
      { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'b' } },
      { sessionUpdate: 'session_info_update', title: 'Run' },
    ];

    for (const update of updates) {
      transcripts.append(
        { workspaceId: 'ws-1', instanceId: 'inst-1', runId: 'run-1' },
        update,
      );
    }

    const stored = transcripts.listForRun('inst-1', 'run-1');
    expect(stored).toHaveLength(updates.length);
    for (let i = 0; i < updates.length; i += 1) {
      expect(stored[i]?.instanceId).toBe('inst-1');
      expect(stored[i]?.runId).toBe('run-1');
      expect(stored[i]?.recordedAt).toMatch(/^\d{4}-/);
      expect(stored[i]?.update).toEqual(updates[i]);
    }

    sqlite.close();
    rmSync(dir, { recursive: true, force: true });
  });
});