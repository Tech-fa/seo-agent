import { Injectable } from '@nestjs/common';
import { namespaceTaskId } from '../agents/namespacing';
import { AgentsService } from '../agents/agents.service';
import { StoreService } from '../store/store.service';
import type { StoreWriteInput } from '../store/store.types';
import { taskToResponse, documentToTask } from './task.mapper';
import { TaskDomainError, TaskErrorCode } from './task.errors';
import {
  knownToolNamesForKind,
  listToolsForKindResponse,
  taskIsUnavailable,
} from './task.tools';
import {
  TASKS_COLLECTION,
  TASK_VERSIONS_COLLECTION,
  type TaskLimits,
  type TaskRecord,
} from './task.types';
import { validateNewTaskSlug, validateTaskWrite } from './task.validation';
import type {
  CreateTaskInput,
  ITasksService,
  ListTasksFilters,
  PatchTaskInput,
} from './tasks.service.interface';

@Injectable()
export class TasksService implements ITasksService {
  readonly moduleId = 'tasks' as const;

  constructor(
    private readonly store: StoreService,
    private readonly agents: AgentsService,
  ) {}

  list(filters: ListTasksFilters = {}) {
    const docs = this.store.find(TASKS_COLLECTION, {
      filters: this.buildFilters(filters),
      sort: [
        { path: 'kind', direction: 'asc' },
        { path: 'group', direction: 'asc' },
        { path: 'name', direction: 'asc' },
      ],
    });

    return docs.map((doc) =>
      this.toResponse(documentToTask(doc)),
    );
  }

  get(id: string) {
    const doc = this.store.get(TASKS_COLLECTION, id);
    if (!doc) {
      return null;
    }
    return this.toResponse(documentToTask(doc));
  }

  getTaskRecord(id: string): TaskRecord | null {
    const doc = this.store.get(TASKS_COLLECTION, id);
    return doc ? documentToTask(doc) : null;
  }

  create(input: CreateTaskInput) {
    if (!this.agents.getPackState(input.kind)) {
      throw new TaskDomainError(
        TaskErrorCode.KIND_NOT_FOUND,
        `Agent kind not found: ${input.kind}`,
      );
    }

    validateNewTaskSlug(input.slug);
    validateTaskWrite(input);

    const id = namespaceTaskId(input.kind, input.slug);
    if (this.store.get(TASKS_COLLECTION, id)) {
      throw new TaskDomainError(
        TaskErrorCode.DUPLICATE_SLUG,
        `Task already exists: ${id}`,
      );
    }

    const knownTools = knownToolNamesForKind(this.agents, input.kind);
    const record: TaskRecord = {
      id,
      kind: input.kind,
      name: input.name.trim(),
      group: input.group?.trim() || undefined,
      instructions: input.instructions,
      doneLooksLike: input.doneLooksLike,
      allowedTools: input.allowedTools ?? [],
      limits: input.limits,
      enabled: input.enabled ?? true,
      version: 1,
      seedVersion: 0,
      editedByYou: true,
      unavailable: false,
    };
    record.unavailable = taskIsUnavailable(record, knownTools);

    this.store.put(TASKS_COLLECTION, record as unknown as StoreWriteInput);
    return this.toResponse(record);
  }

  patch(id: string, input: PatchTaskInput) {
    const existing = this.requireTask(id);
    const merged = { ...existing, ...input };
    if (input.name !== undefined) {
      merged.name = input.name.trim();
    }
    if (input.group !== undefined) {
      merged.group = input.group.trim() || undefined;
    }
    validateTaskWrite(merged);

    const knownTools = knownToolNamesForKind(this.agents, existing.kind);
    merged.unavailable = taskIsUnavailable(merged, knownTools);

    this.store.transaction(() => {
      this.archiveVersion(existing);
      this.store.patch(TASKS_COLLECTION, id, {
        ...input,
        name: merged.name,
        group: merged.group,
        unavailable: merged.unavailable,
        version: existing.version + 1,
        editedByYou: true,
      });
    });

    return this.requireResponse(id);
  }

  duplicate(id: string) {
    const source = this.requireTask(id);
    const newId = this.nextDuplicateId(id);

    const knownTools = knownToolNamesForKind(this.agents, source.kind);
    const copy: TaskRecord = {
      ...source,
      id: newId,
      name: `${source.name} (copy)`,
      version: 1,
      seedVersion: 0,
      editedByYou: true,
      enabled: true,
    };
    copy.unavailable = taskIsUnavailable(copy, knownTools);

    this.store.put(TASKS_COLLECTION, copy as unknown as StoreWriteInput);
    return this.toResponse(copy);
  }

  setEnabled(id: string, enabled: boolean) {
    if (!this.store.get(TASKS_COLLECTION, id)) {
      throw new TaskDomainError(
        TaskErrorCode.NOT_FOUND,
        `Task not found: ${id}`,
      );
    }
    this.store.patch(TASKS_COLLECTION, id, { enabled });
    return this.requireResponse(id);
  }

  listKindTools(kindId: string) {
    if (!this.agents.getPackState(kindId)) {
      throw new TaskDomainError(
        TaskErrorCode.KIND_NOT_FOUND,
        `Agent kind not found: ${kindId}`,
      );
    }
    return listToolsForKindResponse(this.agents, kindId);
  }

  listVersions(taskId: string): TaskRecord[] {
    const versions = this.store.find(TASK_VERSIONS_COLLECTION, {
      filters: [{ path: 'taskId', op: 'eq', value: taskId }],
      sort: [{ path: 'version', direction: 'asc' }],
    });
    return versions.map((v) => {
      const body = v as unknown as { snapshot: TaskRecord };
      return body.snapshot;
    });
  }

  private buildFilters(filters: ListTasksFilters) {
    const out: { path: string; op: 'eq'; value: string }[] = [];
    if (filters.kind) {
      out.push({ path: 'kind', op: 'eq', value: filters.kind });
    }
    if (filters.group) {
      out.push({ path: 'group', op: 'eq', value: filters.group });
    }
    return out.length > 0 ? out : undefined;
  }

  private archiveVersion(task: TaskRecord): void {
    const versionId = `${task.id}@v${task.version}`;
    this.store.put(TASK_VERSIONS_COLLECTION, {
      id: versionId,
      taskId: task.id,
      version: task.version,
      snapshot: { ...task },
    });
  }

  private nextDuplicateId(taskId: string): string {
    let n = 1;
    for (;;) {
      const candidate = `${taskId}-copy-${n}`;
      if (!this.store.get(TASKS_COLLECTION, candidate)) {
        return candidate;
      }
      n += 1;
    }
  }

  private requireTask(id: string): TaskRecord {
    const doc = this.store.get(TASKS_COLLECTION, id);
    if (!doc) {
      throw new TaskDomainError(
        TaskErrorCode.NOT_FOUND,
        `Task not found: ${id}`,
      );
    }
    return documentToTask(doc);
  }

  private requireResponse(id: string) {
    const task = this.requireTask(id);
    return this.toResponse(task);
  }

  private toResponse(task: TaskRecord) {
    const kindState = this.agents.getPackState(task.kind);
    const kindEnabled = kindState?.enabled ?? false;
    const knownTools = knownToolNamesForKind(this.agents, task.kind);
    const unavailable = taskIsUnavailable(task, knownTools);
    return taskToResponse({ ...task, unavailable }, kindEnabled);
  }
}