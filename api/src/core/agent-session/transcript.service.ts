import { Injectable } from '@nestjs/common';
import { StoreService } from '../store/store.service';
import type { SessionUpdate } from './acp.types';

export const TRANSCRIPTS_COLLECTION = 'transcripts' as const;

export interface TranscriptEntry {
  id: string;
  workspaceId: string;
  instanceId: string;
  runId: string;
  recordedAt: string;
  update: SessionUpdate;
  createdAt: string;
  updatedAt: string;
}

@Injectable()
export class TranscriptService {
  constructor(private readonly store: StoreService) {}

  append(
    scope: {
      workspaceId: string;
      instanceId: string;
      runId: string;
    },
    update: SessionUpdate,
    recordedAt = new Date().toISOString(),
  ): TranscriptEntry {
    const doc = this.store.put(TRANSCRIPTS_COLLECTION, {
      workspaceId: scope.workspaceId,
      instanceId: scope.instanceId,
      runId: scope.runId,
      recordedAt,
      update,
    });
    return {
      id: doc.id,
      workspaceId: scope.workspaceId,
      instanceId: scope.instanceId,
      runId: scope.runId,
      recordedAt,
      update,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }

  listForInstance(instanceId: string, limit = 1000): TranscriptEntry[] {
    return this.store
      .find(TRANSCRIPTS_COLLECTION, {
        filters: [{ path: 'instanceId', op: 'eq', value: instanceId }],
        sort: [{ path: 'recordedAt', direction: 'asc' }],
        limit,
      })
      .map((doc) => ({
        id: doc.id,
        workspaceId: String(doc.workspaceId),
        instanceId: String(doc.instanceId),
        runId: String(doc.runId),
        recordedAt: String(doc.recordedAt),
        update: doc.update as SessionUpdate,
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
      }));
  }

  listForRun(instanceId: string, runId: string): TranscriptEntry[] {
    return this.store
      .find(TRANSCRIPTS_COLLECTION, {
        filters: [
          { path: 'instanceId', op: 'eq', value: instanceId },
          { path: 'runId', op: 'eq', value: runId },
        ],
        sort: [{ path: 'recordedAt', direction: 'asc' }],
      })
      .map((doc) => ({
        id: doc.id,
        workspaceId: String(doc.workspaceId),
        instanceId: String(doc.instanceId),
        runId: String(doc.runId),
        recordedAt: String(doc.recordedAt),
        update: doc.update as SessionUpdate,
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
      }));
  }
}