import type { StoreDocument } from '../store/store.types';
import type { WorkspaceRecord } from './workspace.types';

export function toWorkspaceRecord(doc: StoreDocument): WorkspaceRecord {
  return {
    id: doc.id,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    path: String(doc.path ?? ''),
    realPath: String(doc.realPath ?? ''),
    state: (doc.state as WorkspaceRecord['state']) ?? 'active',
    git: Boolean(doc.git),
    gitOrigin: doc.gitOrigin == null ? null : String(doc.gitOrigin),
    gitBranch: doc.gitBranch == null ? null : String(doc.gitBranch),
    name: String(doc.name ?? ''),
    publishBranch: String(doc.publishBranch ?? ''),
    buildCommand: String(doc.buildCommand ?? ''),
    writeLock:
      doc.writeLock && typeof doc.writeLock === 'object'
        ? (doc.writeLock as WorkspaceRecord['writeLock'])
        : null,
  };
}

export function workspaceToResponse(record: WorkspaceRecord) {
  return {
    id: record.id,
    path: record.path,
    state: record.state,
    git: record.git,
    gitOrigin: record.gitOrigin,
    gitBranch: record.gitBranch,
    name: record.name,
    publishBranch: record.publishBranch,
    buildCommand: record.buildCommand,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}