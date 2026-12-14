import { forwardRef, Inject, Injectable, Optional } from '@nestjs/common';
import { WaitAlertsService } from '../mail/wait-alerts.service';
import type { IAgentSessionService } from '../agent-session/agent-session.service.interface';
import { AgentSessionService } from '../agent-session/agent-session.service';
import { AgentsService } from '../agents/agents.service';
import type { IAgentsService } from '../agents/agents.service.interface';
import { ConnectionsService } from '../connections/connections.service';
import type { IConnectionsService } from '../connections/connections.service.interface';
import { EventsService } from '../store/events.service';
import { StoreService } from '../store/store.service';
import { WorkspacesService } from '../workspaces/workspaces.service';
import type { IWorkspacesService } from '../workspaces/workspaces.service.interface';
import {
  budgetLeft as computeBudgetLeft,
  incrementBudgetCounter,
} from './budget';
import { InstanceDomainError, InstanceErrorCode } from './instance.errors';
import { toInstanceRecord } from './instance.mapper';
import {
  applyDiscoveryProfileWrite,
  applyUserProfilePatch,
} from './profile';
import { collectMissingRequirements } from './requirements';
import { validateInstanceSettings } from './settings-validator';
import { transitionInstanceState } from './state-machine';
import {
  INSTANCES_COLLECTION,
  type InstanceRecord,
  type InstanceState,
} from './instance.types';
import type {
  CreateInstanceInput,
  IInstancesService,
  PatchInstanceProfileInput,
  PatchInstanceSettingsInput,
} from './instances.service.interface';
import type { OverviewService } from './overview.service';

@Injectable()
export class InstancesService implements IInstancesService {
  readonly moduleId = 'instances' as const;

  constructor(
    private readonly store: StoreService,
    private readonly events: EventsService,
    @Inject(forwardRef(() => WorkspacesService))
    private readonly workspaces: IWorkspacesService,
    @Inject(AgentsService) private readonly agents: IAgentsService,
    @Inject(forwardRef(() => ConnectionsService))
    private readonly connections: IConnectionsService,
    @Optional()
    @Inject(forwardRef(() => AgentSessionService))
    private readonly agentSessions?: IAgentSessionService,
    @Optional()
    @Inject(forwardRef(() => WaitAlertsService))
    private readonly waitAlerts?: WaitAlertsService,
    @Optional() private readonly overview?: OverviewService,
  ) {}

  list(workspaceId?: string): InstanceRecord[] {
    return this.store
      .find(INSTANCES_COLLECTION, {
        workspaceId,
        sort: [{ path: 'createdAt', direction: 'asc' }],
      })
      .map(toInstanceRecord);
  }

  get(id: string): InstanceRecord | null {
    const doc = this.store.get(INSTANCES_COLLECTION, id);
    return doc ? toInstanceRecord(doc) : null;
  }

  create(input: CreateInstanceInput): InstanceRecord {
    const workspace = this.workspaces.get(input.workspaceId);
    if (!workspace) {
      throw new InstanceDomainError(
        InstanceErrorCode.WORKSPACE_NOT_FOUND,
        'Workspace not found',
      );
    }
    if (workspace.state === 'archived') {
      throw new InstanceDomainError(
        InstanceErrorCode.WORKSPACE_ARCHIVED,
        'Cannot create an instance on an archived workspace',
      );
    }

    const pack = this.agents.getRegistered(input.kindId);
    if (!pack) {
      throw new InstanceDomainError(
        InstanceErrorCode.KIND_NOT_FOUND,
        `Agent kind not found: ${input.kindId}`,
      );
    }
    const packState = this.agents.getPackState(input.kindId);
    if (!packState?.enabled) {
      throw new InstanceDomainError(
        InstanceErrorCode.KIND_DISABLED,
        `Agent kind is disabled: ${input.kindId}`,
      );
    }

    const duplicate = this.store.find(INSTANCES_COLLECTION, {
      workspaceId: input.workspaceId,
      filters: [
        { path: 'kindId', op: 'eq', value: input.kindId },
        { path: 'state.status', op: 'neq', value: 'archived' },
      ],
      limit: 1,
    });
    if (duplicate.length > 0) {
      throw new InstanceDomainError(
        InstanceErrorCode.DUPLICATE_KIND,
        'This workspace already has an instance of this agent kind',
      );
    }

    const requires = pack.manifest.requires;
    const missing = collectMissingRequirements({
      workspaceId: input.workspaceId,
      requiresGit: Boolean(requires.git),
      connections: requires.connections ?? [],
      workspaces: this.workspaces,
      connectionsService: this.connections,
    });
    if (missing.length > 0) {
      throw new InstanceDomainError(
        InstanceErrorCode.REQUIREMENTS_NOT_MET,
        'Workspace does not meet the agent kind requirements',
        { missing },
      );
    }

    const schema = this.agents.getSettingsSchema(input.kindId);
    const settings = validateInstanceSettings(schema, input.settings ?? {});

    const state: InstanceState =
    workspace.state === 'paused'
      ? { status: 'paused', pausedBy: 'workspace' }
      : { status: 'idle' };

    const doc = this.store.put(INSTANCES_COLLECTION, {
      workspaceId: input.workspaceId,
      kindId: input.kindId,
      settings,
      state,
      profile: {},
      budgetCounters: {},
    });
    const record = toInstanceRecord(doc);
    this.events.record(
      { workspaceId: record.workspaceId, instanceId: record.id },
      'instance.created',
      { kindId: record.kindId },
    );
    this.agentSessions?.scheduleInstanceSession(record.id);
    return record;
  }

  patchSettings(
    id: string,
    input: PatchInstanceSettingsInput,
  ): InstanceRecord {
    const current = this.requireInstance(id);
    if (current.state.status === 'archived') {
      throw new InstanceDomainError(
        InstanceErrorCode.ARCHIVED,
        'Cannot change settings on an archived instance',
      );
    }
    const merged = { ...current.settings, ...input.settings };
    const schema = this.agents.getSettingsSchema(current.kindId);
    const settings = validateInstanceSettings(schema, merged);
    const doc = this.store.patch(INSTANCES_COLLECTION, id, { settings });
    return toInstanceRecord(doc);
  }

  patchProfile(
    id: string,
    input: PatchInstanceProfileInput,
  ): InstanceRecord {
    const current = this.requireInstance(id);
    if (current.state.status === 'archived') {
      throw new InstanceDomainError(
        InstanceErrorCode.ARCHIVED,
        'Cannot change profile on an archived instance',
      );
    }
    const profile = applyUserProfilePatch(current.profile, input.profile);
    const doc = this.store.patch(INSTANCES_COLLECTION, id, { profile });
    return toInstanceRecord(doc);
  }

  transitionState(id: string, state: InstanceState): InstanceRecord {
    const current = this.requireInstance(id);
    const next = transitionInstanceState(current.state, state);
    const doc = this.store.patch(INSTANCES_COLLECTION, id, { state: next });
    const record = toInstanceRecord(doc);
    if (next.status === 'waiting') {
      void this.waitAlerts?.onEnterWaiting(current.state, next, record);
    } else if (current.state.status === 'waiting') {
      this.waitAlerts?.clearWaitEpisode(id);
    }
    void this.overview?.notifyInstanceChanged(id);
    return record;
  }

  resumeFromWait(id: string, via = 'manual'): InstanceRecord {
    const current = this.requireInstance(id);
    if (current.state.status !== 'waiting') {
      throw new InstanceDomainError(
        InstanceErrorCode.INVALID_STATE,
        'Instance is not waiting',
      );
    }
    this.events.record(
      { workspaceId: current.workspaceId, instanceId: id },
      'instance.resumed',
      { via },
    );
    return this.transitionState(id, { status: 'idle' });
  }

  writeDiscoveryProfile(
    id: string,
    profile: Record<string, unknown>,
  ): InstanceRecord {
    const current = this.requireInstance(id);
    const next = applyDiscoveryProfileWrite(current.profile, profile);
    const doc = this.store.patch(INSTANCES_COLLECTION, id, { profile: next });
    return toInstanceRecord(doc);
  }

  incrementBudget(
    instanceId: string,
    budgetKey: string,
    period: 'day' | 'week',
  ): InstanceRecord {
    const current = this.requireInstance(instanceId);
    const budgetCounters = incrementBudgetCounter(
      current.budgetCounters,
      budgetKey,
      period,
    );
    const doc = this.store.patch(INSTANCES_COLLECTION, instanceId, {
      budgetCounters,
    });
    return toInstanceRecord(doc);
  }

  budgetLeft(
    instanceId: string,
    budgetKey: string,
    period: 'day' | 'week',
    limit: number,
  ): number {
    const current = this.requireInstance(instanceId);
    return computeBudgetLeft(
      current.budgetCounters,
      budgetKey,
      period,
      limit,
    );
  }

  pauseInstancesForWorkspace(workspaceId: string): void {
    for (const instance of this.list(workspaceId)) {
      if (instance.state.status === 'archived') {
        continue;
      }
      if (instance.state.status === 'paused') {
        continue;
      }
      this.store.patch(INSTANCES_COLLECTION, instance.id, {
        state: { status: 'paused', pausedBy: 'workspace' },
      });
    }
  }

  resumeInstancesForWorkspace(workspaceId: string): void {
    for (const instance of this.list(workspaceId)) {
      if (instance.state.status !== 'paused') {
        continue;
      }
      if (instance.state.pausedBy !== 'workspace') {
        continue;
      }
      this.store.patch(INSTANCES_COLLECTION, instance.id, {
        state: { status: 'idle' },
      });
    }
  }

  archiveInstancesForWorkspace(workspaceId: string): void {
    for (const instance of this.list(workspaceId)) {
      if (instance.state.status === 'archived') {
        continue;
      }
      this.agentSessions?.closeInstanceSession(instance.id);
      this.store.patch(INSTANCES_COLLECTION, instance.id, {
        state: { status: 'archived' },
      });
    }
  }

  private requireInstance(id: string): InstanceRecord {
    const instance = this.get(id);
    if (!instance) {
      throw new InstanceDomainError(
        InstanceErrorCode.NOT_FOUND,
        `Instance not found: ${id}`,
      );
    }
    return instance;
  }
}