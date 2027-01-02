import { forwardRef, Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { AcpClientSpawnOptions } from './acp-client';
import {
  type PermissionDecisionLogEntry,
} from './permission-policy';
import { InstanceSessionManager } from './session-manager';
import { TranscriptService } from './transcript.service';
import { InstanceStreamService } from './instance-stream.service';
import { GitSettingsWatch } from '../git/git-settings-watch';
import { EventsService } from '../store/events.service';
import { InstancesService } from '../instances/instances.service';
import type { IInstancesService } from '../instances/instances.service.interface';
import { WorkspacesService } from '../workspaces/workspaces.service';
import type { IWorkspacesService } from '../workspaces/workspaces.service.interface';
import { ToolsService } from '../tools/tools.service';
import type { IToolsService } from '../tools/tools.service.interface';
import type {
  IAgentSessionService,
  PromptRunResult,
} from './agent-session.service.interface';

@Injectable()
export class AgentSessionService
  implements IAgentSessionService, OnModuleInit, OnModuleDestroy
{
  readonly moduleId = 'agent-session' as const;
  private readonly sessions = new Map<string, InstanceSessionManager>();
  private readonly promptSettledListeners = new Set<
    (instanceId: string, runId: string) => void
  >();
  private readonly updateUnsubs = new Map<string, () => void>();
  private spawnOverride: ((cwd: string) => AcpClientSpawnOptions) | null =
    null;

  constructor(
    private readonly transcript: TranscriptService,
    private readonly stream: InstanceStreamService,
    private readonly events: EventsService,
    @Inject(forwardRef(() => InstancesService))
    private readonly instances: IInstancesService,
    @Inject(forwardRef(() => WorkspacesService))
    private readonly workspaces: IWorkspacesService,
    @Inject(forwardRef(() => ToolsService))
    private readonly tools: IToolsService,
    private readonly gitSettings: GitSettingsWatch,
  ) {}

  onModuleInit(): void {
    for (const instance of this.instances.list()) {
      if (instance.state.status === 'archived') {
        continue;
      }
      this.scheduleInstanceSession(instance.id);
    }
  }

  onModuleDestroy(): void {
    for (const unsub of this.updateUnsubs.values()) {
      unsub();
    }
    this.updateUnsubs.clear();
    for (const session of this.sessions.values()) {
      session.close();
    }
    this.sessions.clear();
  }

  /** @internal tests replace the agent binary with fake-acp-agent.mjs */
  setSpawnOverrideForTests(
    factory: (cwd: string) => AcpClientSpawnOptions,
  ): void {
    this.spawnOverride = factory;
  }

  scheduleInstanceSession(instanceId: string): void {
    void this.getOrCreateManager(instanceId)
      .ensureConnected()
      .catch(() => {
        /* restart policy handles failures */
      });
  }

  closeInstanceSession(instanceId: string): void {
    this.updateUnsubs.get(instanceId)?.();
    this.updateUnsubs.delete(instanceId);
    const manager = this.sessions.get(instanceId);
    manager?.close();
    this.sessions.delete(instanceId);
  }

  async prompt(
    instanceId: string,
    runId: string,
    text: string,
  ): Promise<PromptRunResult> {
    const manager = this.getOrCreateManager(instanceId);
    const work = {
      workspacePath: manager.workspaceRoot,
      workspaceId: manager.workspaceId,
      instanceId,
    };
    this.gitSettings.startAgentWork(work);
    try {
      return await manager.prompt(runId, text);
    } finally {
      this.gitSettings.endAgentWork(work);
    }
  }

  async cancelPrompt(instanceId: string): Promise<void> {
    const manager = this.sessions.get(instanceId);
    await manager?.cancel();
  }

  isPromptInProgress(instanceId: string): boolean {
    return this.sessions.get(instanceId)?.isPromptActive() ?? false;
  }

  getActiveRunId(instanceId: string): string | null {
    return this.sessions.get(instanceId)?.getActiveRunId() ?? null;
  }

  registerPromptSettledListener(
    listener: (instanceId: string, runId: string) => void,
  ): void {
    this.promptSettledListeners.add(listener);
  }

  recheckSessionsAfterWake(): void {
    for (const instance of this.instances.list()) {
      if (instance.state.status === 'archived') {
        continue;
      }
      this.closeInstanceSession(instance.id);
      this.scheduleInstanceSession(instance.id);
    }
  }

  getSessionManagerForTests(instanceId: string): InstanceSessionManager | null {
    return this.sessions.get(instanceId) ?? null;
  }

  private getOrCreateManager(instanceId: string): InstanceSessionManager {
    const existing = this.sessions.get(instanceId);
    if (existing) {
      return existing;
    }
    const instance = this.instances.get(instanceId);
    if (!instance) {
      throw new Error(`Instance not found: ${instanceId}`);
    }
    const workspace = this.workspaces.get(instance.workspaceId);
    if (!workspace) {
      throw new Error(`Workspace not found: ${instance.workspaceId}`);
    }
    const manager = new InstanceSessionManager(
      instanceId,
      instance.workspaceId,
      workspace.realPath,
      {
        transcript: this.transcript,
        logPermission: (entry) => this.logPermissionDecision(entry),
        onRunFailed: (id, runId, reason) =>
          this.recordRunFailed(id, runId, reason),
        onSessionUnstable: (id) => this.markSessionUnstable(id),
        spawnOptions: this.spawnOverride ?? undefined,
      },
      () => {
        this.tools.rotateSessionToken(instanceId);
        return [this.tools.mcpServerConfigForInstance(instanceId)];
      },
    );
    this.wireStream(instanceId, manager);
    this.sessions.set(instanceId, manager);
    return manager;
  }

  private wireStream(
    instanceId: string,
    manager: InstanceSessionManager,
  ): void {
    this.updateUnsubs.get(instanceId)?.();
    const unsubUpdate = manager.subscribeUpdates((runId, update) => {
      this.stream.publishSessionUpdate(instanceId, runId, update);
    });
    const unsubSettled = manager.onPromptSettled((runId) => {
      for (const listener of this.promptSettledListeners) {
        listener(instanceId, runId);
      }
    });
    this.updateUnsubs.set(instanceId, () => {
      unsubUpdate();
      unsubSettled();
    });
  }

  private logPermissionDecision(entry: PermissionDecisionLogEntry): void {
    const instance = entry.instanceId
      ? this.instances.get(entry.instanceId)
      : null;
    this.events.record(
      {
        workspaceId: instance?.workspaceId ?? null,
        instanceId: entry.instanceId ?? null,
      },
      'session.permission_decision',
      {
        request: entry.request,
        outcome: entry.decision.outcome,
        reason: entry.decision.reason,
        selectedOptionId: entry.decision.selectedOptionId,
      },
    );
  }

  private recordRunFailed(
    instanceId: string,
    runId: string,
    reason: string,
  ): void {
    const instance = this.instances.get(instanceId);
    this.events.record(
      {
        workspaceId: instance?.workspaceId ?? null,
        instanceId,
      },
      'run.failed',
      { runId, reason },
    );
  }

  private markSessionUnstable(instanceId: string): void {
    this.instances.transitionState(instanceId, {
      status: 'waiting',
      reason: 'session_unstable',
    });
  }
}