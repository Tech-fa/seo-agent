import type { IStoreService } from '../store/store.service.interface';
import type { StoreWriteInput } from '../store/store.types';
import type { PackSeedTask, PackSeedView } from '../sdk/pack-types';
import { namespaceTaskId, namespaceViewId } from './namespacing';

export const TASKS_COLLECTION = 'tasks';
export const VIEWS_COLLECTION = 'views';
export const AGENT_KINDS_COLLECTION = 'agent_kinds';

interface TaskBody {
  id: string;
  kind: string;
  name: string;
  group?: string;
  instructions: string;
  doneLooksLike?: string;
  allowedTools?: string[];
  limits?: Record<string, unknown>;
  enabled: boolean;
  version: number;
  seedVersion: number;
  editedByYou: boolean;
}

interface ViewBody {
  id: string;
  kind: string;
  title: string;
  seedVersion: number;
  editedByYou: boolean;
  body: Record<string, unknown>;
}

function taskFromSeed(kindId: string, seed: PackSeedTask): TaskBody {
  return {
    id: namespaceTaskId(kindId, seed.slug),
    kind: kindId,
    name: seed.name,
    group: seed.group,
    instructions: seed.instructions,
    doneLooksLike: seed.doneLooksLike,
    allowedTools: seed.allowedTools,
    limits: seed.limits as Record<string, unknown> | undefined,
    enabled: seed.enabled ?? true,
    version: 1,
    seedVersion: seed.seedVersion,
    editedByYou: false,
  };
}

function viewFromSeed(kindId: string, seed: PackSeedView): ViewBody {
  return {
    id: namespaceViewId(kindId, seed.slug),
    kind: kindId,
    title: seed.title,
    seedVersion: seed.seedVersion,
    editedByYou: false,
    body: seed.body,
  };
}

export function upsertSeedTasks(
  store: IStoreService,
  kindId: string,
  seeds: PackSeedTask[],
): void {
  store.transaction(() => {
    for (const seed of seeds) {
      const id = namespaceTaskId(kindId, seed.slug);
      const existing = store.get(TASKS_COLLECTION, id);
      const next = taskFromSeed(kindId, seed);

      if (!existing) {
        store.put(TASKS_COLLECTION, next as unknown as StoreWriteInput);
        continue;
      }

      const body = existing as unknown as TaskBody;
      if (body.editedByYou) {
        continue;
      }

      if (seed.seedVersion <= body.seedVersion) {
        continue;
      }

      store.patch(TASKS_COLLECTION, id, {
        name: next.name,
        group: next.group,
        instructions: next.instructions,
        doneLooksLike: next.doneLooksLike,
        allowedTools: next.allowedTools,
        limits: next.limits,
        enabled: next.enabled,
        seedVersion: next.seedVersion,
        version: body.version + 1,
      });
    }
  });
}

export function upsertSeedViews(
  store: IStoreService,
  kindId: string,
  seeds: PackSeedView[],
): void {
  store.transaction(() => {
    for (const seed of seeds) {
      const id = namespaceViewId(kindId, seed.slug);
      const existing = store.get(VIEWS_COLLECTION, id);
      const next = viewFromSeed(kindId, seed);

      if (!existing) {
        store.put(VIEWS_COLLECTION, next as unknown as StoreWriteInput);
        continue;
      }

      const body = existing as unknown as ViewBody;
      if (body.editedByYou) {
        continue;
      }

      if (seed.seedVersion <= body.seedVersion) {
        continue;
      }

      store.patch(VIEWS_COLLECTION, id, {
        title: next.title,
        body: next.body,
        seedVersion: next.seedVersion,
      });
    }
  });
}

export function persistPackState(
  store: IStoreService,
  state: {
    kindId: string;
    enabled: boolean;
    version: string;
    problems: string[];
    manifest: Record<string, unknown>;
  },
): void {
  const id = `code:${state.kindId}`;
  store.put(AGENT_KINDS_COLLECTION, {
    id,
    kindId: state.kindId,
    source: 'code',
    enabled: state.enabled,
    version: state.version,
    problems: state.problems,
    manifest: state.manifest,
  });
}