import type { StoreDocument } from '../store/store.types';
import type { TaskRecord } from './task.types';

export interface TaskResponse extends TaskRecord {
  kindEnabled: boolean;
}

export function documentToTask(doc: StoreDocument): TaskRecord {
  return doc as unknown as TaskRecord;
}

export function taskToResponse(
  task: TaskRecord,
  kindEnabled: boolean,
): TaskResponse {
  return {
    ...task,
    kindEnabled,
  };
}