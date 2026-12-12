import type { TaskLimits, TaskRecord } from './task.types';
import type { TaskResponse } from './task.mapper';

export interface CreateTaskInput {
  kind: string;
  slug: string;
  name: string;
  group?: string;
  instructions: string;
  doneLooksLike?: string;
  allowedTools?: string[];
  limits?: TaskLimits;
  enabled?: boolean;
}

export interface PatchTaskInput {
  name?: string;
  group?: string;
  instructions?: string;
  doneLooksLike?: string;
  allowedTools?: string[];
  limits?: TaskLimits;
  enabled?: boolean;
}

export interface ListTasksFilters {
  kind?: string;
  group?: string;
}

/** Public contract for the `tasks` core module. */
export interface ITasksService {
  readonly moduleId: 'tasks';

  list(filters?: ListTasksFilters): TaskResponse[];
  get(id: string): TaskResponse | null;
  create(input: CreateTaskInput): TaskResponse;
  patch(id: string, input: PatchTaskInput): TaskResponse;
  duplicate(id: string): TaskResponse;
  setEnabled(id: string, enabled: boolean): TaskResponse;
  listKindTools(
    kindId: string,
  ): { name: string; description: string; readOnly: boolean }[];
  listVersions(taskId: string): TaskRecord[];
  getTaskRecord(id: string): TaskRecord | null;
}