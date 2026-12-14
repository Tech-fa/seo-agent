import { realpathSync } from 'node:fs';
import { basename, isAbsolute } from 'node:path';
import { existsSync } from 'node:fs';
import { forwardRef, Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { InstancesService } from '../instances/instances.service';
import type { IInstancesService } from '../instances/instances.service.interface';
import { EventsService } from '../store/events.service';
import { StoreService } from '../store/store.service';
import { readGitFacts } from './git-facts';
import type { AcquireResult } from './write-lock';
import { WriteLock } from './write-lock';
import { toWorkspaceRecord, workspaceToResponse } from './workspace.mapper';
import {
  WorkspaceDomainError,
  WorkspaceErrorCode,
} from './workspace.errors';
import type {
  CreateWorkspaceInput,
  IWorkspacesService,
  UpdateWorkspaceSettingsInput,
} from './workspaces.service.interface';
import { WORKSPACES_COLLECTION, type WorkspaceRecord } from './workspace.types';

export { workspaceToResponse };

@Injectable()
export class WorkspacesService implements IWorkspacesService, OnModuleInit {
  readonly moduleId = 'workspaces' as const;
  private writeLock!: WriteLock;

  constructor(
    private readonly store: StoreService,
    private readonly events: EventsService,
    @Inject(forwardRef(() => InstancesService))
    private readonly instances: IInstancesService,
  ) {
    this.writeLock = new WriteLock(this.store);
  }

  onModuleInit(): void {
    this.writeLock.releaseStaleLocksOnStart();
  }

  list(): WorkspaceRecord[] {
    return this.store
      .find(WORKSPACES_COLLECTION, {
        sort: [{ path: 'name', direction: 'asc' }],
      })
      .map(toWorkspaceRecord);
  }

  get(id: string): WorkspaceRecord | null {
    const doc = this.store.get(WORKSPACES_COLLECTION, id);
    return doc ? toWorkspaceRecord(doc) : null;
  }

  create(input: CreateWorkspaceInput): WorkspaceRecord {
    const path = input.path.trim();
    if (!isAbsolute(path)) {
      throw new WorkspaceDomainError(
        WorkspaceErrorCode.PATH_NOT_FOUND,
        'Workspace path must be absolute',
      );
    }
    if (!existsSync(path)) {
      throw new WorkspaceDomainError(
        WorkspaceErrorCode.PATH_NOT_FOUND,
        `Path does not exist: ${path}`,
      );
    }

    const resolved = realpathSync.native(path);
    const duplicate = this.store.find(WORKSPACES_COLLECTION, {
      filters: [{ path: 'realPath', op: 'eq', value: resolved }],
      limit: 1,
    });
    if (duplicate.length > 0) {
      throw new WorkspaceDomainError(
        WorkspaceErrorCode.PATH_ALREADY_ADDED,
        'This folder is already registered as a workspace',
      );
    }

    const gitFacts = readGitFacts(resolved);
    const folderName = basename(resolved);
    const publishBranch = gitFacts.gitBranch ?? '';

    const doc = this.store.put(WORKSPACES_COLLECTION, {
      path,
      realPath: resolved,
      state: 'active',
      git: gitFacts.git,
      gitOrigin: gitFacts.gitOrigin,
      gitBranch: gitFacts.gitBranch,
      name: folderName,
      publishBranch,
      buildCommand: '',
      writeLock: null,
    });

    const record = toWorkspaceRecord(doc);
    this.events.record(
      { workspaceId: record.id },
      'workspace.created',
      { path: record.path, git: record.git },
    );
    return record;
  }

  updateSettings(
    id: string,
    input: UpdateWorkspaceSettingsInput,
  ): WorkspaceRecord {
    this.requireWorkspace(id);
    const patch: Record<string, unknown> = {};
    if (input.name !== undefined) {
      patch.name = input.name.trim();
    }
    if (input.publishBranch !== undefined) {
      patch.publishBranch = input.publishBranch.trim();
    }
    if (input.buildCommand !== undefined) {
      patch.buildCommand = input.buildCommand;
    }
    const doc = this.store.patch(WORKSPACES_COLLECTION, id, patch);
    return toWorkspaceRecord(doc);
  }

  pause(id: string): WorkspaceRecord {
    const workspace = this.requireWorkspace(id);
    if (workspace.state === 'archived') {
      throw new WorkspaceDomainError(
        WorkspaceErrorCode.ARCHIVED,
        'Cannot pause an archived workspace',
      );
    }
    if (workspace.state === 'paused') {
      return workspace;
    }
    this.instances.pauseInstancesForWorkspace(id);
    const doc = this.store.patch(WORKSPACES_COLLECTION, id, { state: 'paused' });
    this.events.record({ workspaceId: id }, 'workspace.paused', {});
    return toWorkspaceRecord(doc);
  }

  resume(id: string): WorkspaceRecord {
    const workspace = this.requireWorkspace(id);
    if (workspace.state === 'archived') {
      throw new WorkspaceDomainError(
        WorkspaceErrorCode.ARCHIVED,
        'Cannot resume an archived workspace',
      );
    }
    if (workspace.state === 'active') {
      return workspace;
    }
    const doc = this.store.patch(WORKSPACES_COLLECTION, id, { state: 'active' });
    this.instances.resumeInstancesForWorkspace(id);
    this.events.record({ workspaceId: id }, 'workspace.resumed', {});
    return toWorkspaceRecord(doc);
  }

  archive(id: string): WorkspaceRecord {
    const workspace = this.requireWorkspace(id);
    if (workspace.state === 'archived') {
      return workspace;
    }
    this.instances.archiveInstancesForWorkspace(id);
    const doc = this.store.patch(WORKSPACES_COLLECTION, id, {
      state: 'archived',
      writeLock: null,
    });
    this.events.record({ workspaceId: id }, 'workspace.archived', {});
    return toWorkspaceRecord(doc);
  }

  acquireWriteLock(workspaceId: string, holderRunId: string): AcquireResult {
    return this.writeLock.acquire(workspaceId, holderRunId);
  }

  releaseWriteLock(workspaceId: string, holderRunId: string): void {
    this.writeLock.release(workspaceId, holderRunId);
  }

  heartbeatWriteLock(workspaceId: string, holderRunId: string): void {
    this.writeLock.heartbeat(workspaceId, holderRunId);
  }

  meetsGitRequirement(id: string, requiresGit: boolean): boolean {
    if (!requiresGit) {
      return true;
    }
    const workspace = this.get(id);
    return Boolean(
      workspace?.git && workspace.gitOrigin && workspace.gitBranch,
    );
  }

  private requireWorkspace(id: string): WorkspaceRecord {
    const workspace = this.get(id);
    if (!workspace) {
      throw new WorkspaceDomainError(
        WorkspaceErrorCode.NOT_FOUND,
        `Workspace not found: ${id}`,
      );
    }
    return workspace;
  }
}