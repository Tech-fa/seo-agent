import { namespaceTaskId } from './namespacing';
import type { IStoreService } from '../store/store.service.interface';
import type { StoreWriteInput } from '../store/store.types';
import { TASKS_COLLECTION } from '../tasks/task.types';
import { AGENT_KINDS_COLLECTION } from './seed-sync';
import type {
  DataDefinedExportBundle,
  DataDefinedKindRecord,
  DataDefinedKindWriteInput,
  DataDefinedTaskDraft,
} from './data-defined.types';
import { DATA_DEFINED_EXPORT_VERSION } from './data-defined.types';
import { documentToTask } from '../tasks/task.mapper';

export function recordToExportBundle(
  record: DataDefinedKindRecord,
  tasks: DataDefinedTaskDraft[],
): DataDefinedExportBundle {
  return {
    formatVersion: DATA_DEFINED_EXPORT_VERSION,
    id: record.kindId,
    name: record.name,
    description: record.description,
    rolePrompt: record.rolePrompt,
    requires: record.requires ?? {},
    budgets: record.budgets ?? [],
    actionTypes: record.actionTypes ?? [],
    settingsSchema: record.settingsSchema,
    tasks,
  };
}

export function exportBundleToWriteInput(
  bundle: DataDefinedExportBundle,
  kindId: string,
): DataDefinedKindWriteInput {
  return {
    id: kindId,
    name: bundle.name,
    description: bundle.description,
    rolePrompt: bundle.rolePrompt,
    requires: bundle.requires,
    budgets: bundle.budgets,
    actionTypes: bundle.actionTypes,
    settingsSchema: bundle.settingsSchema,
    tasks: bundle.tasks,
    enabled: true,
  };
}

export function loadTasksForKind(
  store: IStoreService,
  kindId: string,
): DataDefinedTaskDraft[] {
  const docs = store.find(TASKS_COLLECTION, {
    filters: [{ path: 'kind', op: 'eq', value: kindId }],
  });
  return docs.map((doc) => {
    const task = documentToTask(doc);
    const slug = task.id.slice(kindId.length + 1);
    return {
      slug,
      name: task.name,
      group: task.group,
      instructions: task.instructions,
      doneLooksLike: task.doneLooksLike,
      allowedTools: task.allowedTools ?? [],
      limits: task.limits,
      enabled: task.enabled,
    };
  });
}

export function upsertDataDefinedTasks(
  store: IStoreService,
  kindId: string,
  tasks: DataDefinedTaskDraft[],
): void {
  store.transaction(() => {
    const existingIds = new Set(
      store
        .find(TASKS_COLLECTION, {
          filters: [{ path: 'kind', op: 'eq', value: kindId }],
        })
        .map((d) => d.id),
    );
    const nextIds = new Set<string>();

    for (const task of tasks) {
      const id = namespaceTaskId(kindId, task.slug);
      nextIds.add(id);
      const body = {
        id,
        kind: kindId,
        name: task.name.trim(),
        group: task.group?.trim() || undefined,
        instructions: task.instructions,
        doneLooksLike: task.doneLooksLike,
        allowedTools: task.allowedTools ?? [],
        limits: task.limits,
        enabled: task.enabled ?? true,
        version: 1,
        seedVersion: 0,
        editedByYou: true,
        unavailable: false,
      };
      if (store.get(TASKS_COLLECTION, id)) {
        store.patch(TASKS_COLLECTION, id, body);
      } else {
        store.put(TASKS_COLLECTION, body as unknown as StoreWriteInput);
      }
    }

    for (const id of existingIds) {
      if (!nextIds.has(id)) {
        store.delete(TASKS_COLLECTION, id);
      }
    }
  });
}

export function readDataDefinedRecord(
  store: IStoreService,
  kindId: string,
): DataDefinedKindRecord | null {
  const doc = store.get(AGENT_KINDS_COLLECTION, kindId);
  if (!doc || doc.source !== 'data') {
    return null;
  }
  return doc as unknown as DataDefinedKindRecord;
}