import type { IStoreService } from '../store/store.service.interface';
import type {
  CountQuery,
  FindQuery,
  StoreDocument,
  StoreWriteInput,
} from '../store/store.types';

const PLATFORM_COLLECTIONS = new Set([
  'workspaces',
  'instances',
  'tasks',
  'task_versions',
  'runs',
  'transcripts',
  'changes',
  'approvals',
  'contacts',
  'views',
  'events',
  'platform_events',
  'agent_kinds',
]);

export interface ScopedStoreOptions {
  workspaceId: string;
  instanceId: string;
  kindId: string;
  workspaceWideReadOnly?: boolean;
}

function packCollectionPrefix(kindId: string): string {
  return `${kindId.replace(/-/g, '_')}_`;
}

function isPackCollection(name: string, kindId: string): boolean {
  if (PLATFORM_COLLECTIONS.has(name)) {
    return false;
  }
  return name.startsWith(packCollectionPrefix(kindId));
}

export function createScopedStore(
  inner: IStoreService,
  options: ScopedStoreOptions,
): IStoreService {
  const { workspaceId, instanceId, kindId, workspaceWideReadOnly } = options;

  const guardCollection = (collection: string, writing: boolean): void => {
    if (PLATFORM_COLLECTIONS.has(collection)) {
      if (writing) {
        throw new Error(`Cannot write platform collection: ${collection}`);
      }
      return;
    }
    if (!isPackCollection(collection, kindId)) {
      throw new Error(`Collection not allowed for kind: ${collection}`);
    }
    if (writing && workspaceWideReadOnly) {
      throw new Error('Workspace-wide tools are read-only');
    }
  };

  const scopeQuery = (
    collection: string,
    query?: FindQuery | CountQuery,
  ): FindQuery | CountQuery | undefined => {
    if (workspaceWideReadOnly && isPackCollection(collection, kindId)) {
      return { ...query, workspaceId };
    }
    if (isPackCollection(collection, kindId)) {
      return { ...query, workspaceId, instanceId };
    }
    return query;
  };

  return {
    moduleId: inner.moduleId,
    get(collection: string, id: string): StoreDocument | null {
      guardCollection(collection, false);
      const doc = inner.get(collection, id);
      if (!doc) {
        return null;
      }
      if (
        isPackCollection(collection, kindId) &&
        !workspaceWideReadOnly &&
        doc.instanceId !== instanceId
      ) {
        return null;
      }
      if (
        workspaceWideReadOnly &&
        isPackCollection(collection, kindId) &&
        doc.workspaceId !== workspaceId
      ) {
        return null;
      }
      return doc;
    },
    put(collection: string, document: StoreWriteInput): StoreDocument {
      guardCollection(collection, true);
      if (isPackCollection(collection, kindId)) {
        return inner.put(collection, {
          ...document,
          workspaceId,
          instanceId,
        });
      }
      throw new Error(`put not allowed on ${collection}`);
    },
    patch(
      collection: string,
      id: string,
      patch: Record<string, unknown>,
    ): StoreDocument {
      guardCollection(collection, true);
      const existing = inner.get(collection, id);
      if (
        !existing ||
        (isPackCollection(collection, kindId) &&
          !workspaceWideReadOnly &&
          existing.instanceId !== instanceId)
      ) {
        throw new Error('Document not found');
      }
      return inner.patch(collection, id, patch);
    },
    find(collection: string, query?: FindQuery): StoreDocument[] {
      guardCollection(collection, false);
      return inner.find(collection, scopeQuery(collection, query));
    },
    delete(collection: string, id: string): boolean {
      guardCollection(collection, true);
      const existing = inner.get(collection, id);
      if (
        !existing ||
        (isPackCollection(collection, kindId) &&
          existing.instanceId !== instanceId)
      ) {
        return false;
      }
      return inner.delete(collection, id);
    },
    count(collection: string, query?: CountQuery): number {
      guardCollection(collection, false);
      return inner.count(collection, scopeQuery(collection, query));
    },
    transaction<T>(fn: (store: IStoreService) => T): T {
      return inner.transaction((tx) => fn(createScopedStore(tx, options)));
    },
    ensureIndex(collection: string, jsonPath: string): void {
      inner.ensureIndex(collection, jsonPath);
    },
  };
}