import type { StoreDocument } from '../store/store.types';
import type { InstanceRecord, InstanceState } from './instance.types';

function asState(value: unknown): InstanceState {
  if (typeof value === 'object' && value !== null && 'status' in value) {
    return value as InstanceState;
  }
  return { status: 'idle' };
}

export function toInstanceRecord(doc: StoreDocument): InstanceRecord {
  return {
    id: doc.id,
    workspaceId: String(doc.workspaceId ?? ''),
    kindId: String(doc.kindId ?? ''),
    settings: (doc.settings as Record<string, unknown>) ?? {},
    state: asState(doc.state),
    profile: (doc.profile as InstanceRecord['profile']) ?? {},
    budgetCounters:
      (doc.budgetCounters as InstanceRecord['budgetCounters']) ?? {},
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export function instanceToResponse(record: InstanceRecord): InstanceRecord {
  return record;
}