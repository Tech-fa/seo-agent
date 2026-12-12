import type { IStoreService } from '../store/store.service.interface';
import { toWorkspaceRecord } from './workspace.mapper';
import {
  WorkspaceDomainError,
  WorkspaceErrorCode,
} from './workspace.errors';
import {
  WORKSPACES_COLLECTION,
  type WorkspaceWriteLock,
} from './workspace.types';

export const WRITE_LOCK_STALE_MS = 2 * 60 * 1000;

export type AcquireResult =
  | { acquired: true }
  | { acquired: false; holderRunId: string };

export function isWriteLockStale(
  lock: WorkspaceWriteLock | null | undefined,
  nowMs: number,
): boolean {
  if (!lock?.heartbeatAt) {
    return true;
  }
  const heartbeatMs = Date.parse(lock.heartbeatAt);
  if (Number.isNaN(heartbeatMs)) {
    return true;
  }
  return nowMs - heartbeatMs > WRITE_LOCK_STALE_MS;
}

export class WriteLock {
  constructor(private readonly store: IStoreService) {}

  releaseStaleLocksOnStart(nowMs = Date.now()): void {
    const docs = this.store.find(WORKSPACES_COLLECTION);
    for (const doc of docs) {
      const workspace = toWorkspaceRecord(doc);
      const lock = workspace.writeLock;
      if (lock && isWriteLockStale(lock, nowMs)) {
        this.store.patch(WORKSPACES_COLLECTION, workspace.id, { writeLock: null });
      }
    }
  }

  acquire(workspaceId: string, holderRunId: string, nowMs = Date.now()): AcquireResult {
    return this.store.transaction((tx) => {
      const doc = tx.get(WORKSPACES_COLLECTION, workspaceId);
      if (!doc) {
        throw new WorkspaceDomainError(
          WorkspaceErrorCode.NOT_FOUND,
          `Workspace not found: ${workspaceId}`,
        );
      }
      const workspace = toWorkspaceRecord(doc);
      const lock = workspace.writeLock;
      const heartbeatAt = new Date(nowMs).toISOString();

      if (lock && !isWriteLockStale(lock, nowMs) && lock.holderRunId !== holderRunId) {
        return { acquired: false, holderRunId: lock.holderRunId };
      }

      tx.patch(WORKSPACES_COLLECTION, workspaceId, {
        writeLock: { holderRunId, heartbeatAt },
      });
      return { acquired: true };
    });
  }

  release(workspaceId: string, holderRunId: string): void {
    this.store.transaction((tx) => {
      const doc = tx.get(WORKSPACES_COLLECTION, workspaceId);
      if (!doc) {
        throw new WorkspaceDomainError(
          WorkspaceErrorCode.NOT_FOUND,
          `Workspace not found: ${workspaceId}`,
        );
      }
      const workspace = toWorkspaceRecord(doc);
      const lock = workspace.writeLock;
      if (lock?.holderRunId === holderRunId) {
        tx.patch(WORKSPACES_COLLECTION, workspaceId, { writeLock: null });
      }
    });
  }

  heartbeat(workspaceId: string, holderRunId: string, nowMs = Date.now()): void {
    this.store.transaction((tx) => {
      const doc = tx.get(WORKSPACES_COLLECTION, workspaceId);
      if (!doc) {
        return;
      }
      const workspace = toWorkspaceRecord(doc);
      const lock = workspace.writeLock;
      if (lock?.holderRunId === holderRunId) {
        tx.patch(WORKSPACES_COLLECTION, workspaceId, {
          writeLock: {
            holderRunId,
            heartbeatAt: new Date(nowMs).toISOString(),
          },
        });
      }
    });
  }
}