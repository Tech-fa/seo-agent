import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import { WriteLock, WRITE_LOCK_STALE_MS } from './write-lock';
import { WORKSPACES_COLLECTION } from './workspace.types';

describe('WriteLock (AC-4, FR-WS-05)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  function createLock() {
    const dir = mkdtempSync(join(tmpdir(), 'write-lock-'));
    const sqlite = new SqliteStore(join(dir, 'store.sqlite'));
    const store = new StoreService();
    store.attachForTests(sqlite);
    store.put(WORKSPACES_COLLECTION, {
      path: '/tmp/w',
      realPath: '/tmp/w',
      state: 'active',
      git: false,
      gitOrigin: null,
      gitBranch: null,
      name: 'w',
      publishBranch: '',
      buildCommand: '',
      writeLock: null,
    });
    const workspaceId = store.find(WORKSPACES_COLLECTION)[0]?.id as string;
    const lock = new WriteLock(store);
    return {
      lock,
      store,
      workspaceId,
      cleanup: () => {
        sqlite.close();
        rmSync(dir, { recursive: true, force: true });
      },
    };
  }

  it('refuses a second holder, then grants after release; takes over stale lock', () => {
    const { lock, store, workspaceId, cleanup } = createLock();
    const now = Date.now();
    jest.setSystemTime(now);

    try {
      const first = lock.acquire(workspaceId, 'run-a', now);
      expect(first).toEqual({ acquired: true });

      const denied = lock.acquire(workspaceId, 'run-b', now);
      expect(denied).toEqual({ acquired: false, holderRunId: 'run-a' });

      lock.release(workspaceId, 'run-a');
      const second = lock.acquire(workspaceId, 'run-b', now);
      expect(second).toEqual({ acquired: true });

      lock.release(workspaceId, 'run-b');

      const staleAt = now + WRITE_LOCK_STALE_MS + 60_000;
      store.put(WORKSPACES_COLLECTION, {
        id: workspaceId,
        writeLock: {
          holderRunId: 'run-dead',
          heartbeatAt: new Date(now).toISOString(),
        },
      });

      const takeover = lock.acquire(workspaceId, 'run-c', staleAt);
      expect(takeover).toEqual({ acquired: true });

      const doc = store.get(WORKSPACES_COLLECTION, workspaceId);
      expect(doc?.writeLock).toEqual({
        holderRunId: 'run-c',
        heartbeatAt: new Date(staleAt).toISOString(),
      });
    } finally {
      cleanup();
    }
  });
});