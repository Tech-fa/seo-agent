import {
  Inject,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  forwardRef,
} from '@nestjs/common';
import type { IAgentSessionService } from '../agent-session/agent-session.service.interface';
import { AgentSessionService } from '../agent-session/agent-session.service';
import { MessagesService } from '../agent-session/messages.service';
import { AgentsService } from '../agents/agents.service';
import type { IAgentsService } from '../agents/agents.service.interface';
import { ChangesService } from '../changes/changes.service';
import type { IChangesService } from '../changes/changes.service.interface';
import { InstancesService } from '../instances/instances.service';
import type { IInstancesService } from '../instances/instances.service.interface';
import { INSTANCES_COLLECTION, type InstanceRecord } from '../instances/instance.types';
import { knownToolNamesForKind } from '../tasks/task.tools';
import { TASKS_COLLECTION } from '../tasks/task.types';
import { documentToTask } from '../tasks/task.mapper';
import { EventsService } from '../store/events.service';
import { StoreService } from '../store/store.service';
import { PassContextStore } from '../tools/pass-context.store';
import { ApprovalsService } from '../approvals/approvals.service';
import { ToolsService } from '../tools/tools.service';
import type { IToolsService } from '../tools/tools.service.interface';
import { RUNS_COLLECTION } from '../tools/builtin-tools';
import { WorkspacesService } from '../workspaces/workspaces.service';
import type { IWorkspacesService } from '../workspaces/workspaces.service.interface';
import { WriteLock, isWriteLockStale } from '../workspaces/write-lock';
import type { EligibilityDeps } from './eligibility';
import type { ILoopService } from './loop.service.interface';
import {
  readPlatformLoopConfig,
  writePlatformLoopConfig,
  DEFAULT_PASS_INTERVAL_MINUTES,
} from './loop-settings';
import { PassRunner } from './pass-runner';
import { pickInstancesToStart, type SchedulerDeps } from './scheduler';
import { buildSummaryProviders } from './summary-providers';
import { recoverInterruptedPasses } from './loop-recovery';
import { LOOP_TICK_MS, type InstanceLoopMeta } from './loop.types';
import {
  detectSleepWake,
  interruptPassesOnSleepWake,
} from './sleep-wake';
import { maybeRunScheduledStoreBackup } from './backup-scheduler';
import { writePlatformOperationsConfig } from './operations-settings';

@Injectable()
export class LoopService implements ILoopService, OnModuleInit, OnModuleDestroy {
  readonly moduleId = 'loop' as const;

  private readonly writeLock: WriteLock;
  private readonly activePasses = new Set<string>();
  private readonly workspacePasses = new Map<string, string>();
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private lastTickAtMs: number | null = null;
  private nowMs = () => Date.now();

  constructor(
    private readonly store: StoreService,
    private readonly events: EventsService,
    @Inject(forwardRef(() => InstancesService))
    private readonly instances: IInstancesService,
    @Inject(forwardRef(() => WorkspacesService))
    private readonly workspaces: IWorkspacesService,
    private readonly agents: AgentsService,
    private readonly changes: ChangesService,
    private readonly passContext: PassContextStore,
    @Inject(forwardRef(() => ToolsService))
    private readonly tools: IToolsService,
    @Inject(forwardRef(() => AgentSessionService))
    private readonly sessions: IAgentSessionService,
    @Inject(forwardRef(() => MessagesService))
    private readonly messages: MessagesService,
    @Inject(forwardRef(() => ApprovalsService))
    private readonly approvals: ApprovalsService,
  ) {
    this.writeLock = new WriteLock(store);
  }

  onModuleInit(): void {
    writePlatformLoopConfig(this.store, {});
    writePlatformOperationsConfig(this.store, {});
    this.markInterruptedPasses();
    this.startScheduler();
  }

  onModuleDestroy(): void {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  /** @internal tests adjust clock */
  setClockForTests(nowMs: () => number): void {
    this.nowMs = nowMs;
  }

  /** @internal tests run one scheduler tick */
  tickForTests(): void {
    this.tick();
  }

  getPassContextStoreForTests(): PassContextStore {
    return this.passContext;
  }

  createPassRunnerForTests(): PassRunner {
    return new PassRunner(this.passRunnerDeps());
  }

  private startScheduler(): void {
    this.tickTimer = setInterval(() => this.tick(), LOOP_TICK_MS);
  }

  private tick(): void {
    const now = this.nowMs();
    if (detectSleepWake(this.lastTickAtMs, now)) {
      void this.handleSleepWake();
    }
    this.lastTickAtMs = now;
    maybeRunScheduledStoreBackup(this.store, now);

    const config = readPlatformLoopConfig(this.store);
    const deps: SchedulerDeps = {
      listInstances: () => this.instances.list(),
      getWorkspace: (id) => this.workspaces.get(id),
      getLoopMeta: (id) => this.readLoopMeta(id),
      isKindEnabled: (kindId) => this.agents.getPackState(kindId)?.enabled ?? false,
      isWriteLockFree: (workspaceId) => {
        const workspace = this.workspaces.get(workspaceId);
        if (!workspace?.writeLock) {
          return true;
        }
        if (this.workspacePasses.has(workspaceId)) {
          return false;
        }
        return isWriteLockStale(workspace.writeLock, this.nowMs());
      },
      hasWorkspaceActivePass: (workspaceId) =>
        this.workspacePasses.has(workspaceId),
      activePassCount: () => this.activePasses.size,
      maxConcurrentPasses: config.maxConcurrentPasses,
      nowMs: () => this.nowMs(),
    };

    for (const pick of pickInstancesToStart(deps)) {
      void this.startPass(pick.instance);
    }
  }

  private async startPass(instance: InstanceRecord): Promise<void> {
    if (this.activePasses.has(instance.id)) {
      return;
    }
    this.activePasses.add(instance.id);
    const runner = new PassRunner(this.passRunnerDeps());
    try {
      const result = await runner.runPass(instance);
      this.events.record(
        { workspaceId: instance.workspaceId, instanceId: instance.id },
        'pass.completed',
        { runId: result.runId, outcome: result.outcome },
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'pass_failed';
      this.events.record(
        { workspaceId: instance.workspaceId, instanceId: instance.id },
        'pass.failed',
        { message },
      );
    } finally {
      this.activePasses.delete(instance.id);
    }
  }

  private passRunnerDeps(): import('./pass-runner').PassRunnerDeps {
    const config = readPlatformLoopConfig(this.store);
    return {
      store: this.store,
      instances: this.instances,
      sessions: this.sessions,
      tools: this.tools,
      passContext: this.passContext,
      platformConfig: config,
      nowMs: () => this.nowMs(),
      rolePromptFor: (kindId) =>
        this.agents.getRegistered(kindId)?.manifest.rolePrompt ?? '',
      discoveryTaskId: (kindId) => this.agents.getDiscoveryTaskSlug(kindId),
      listTasksForKind: (kindId) =>
        this.store
          .find(TASKS_COLLECTION, {
            filters: [{ path: 'kind', op: 'eq', value: kindId }],
          })
          .map((doc) => documentToTask(doc)),
      getLoopMeta: (id) => this.readLoopMeta(id),
      setLoopMeta: (id, meta) => this.writeLoopMeta(id, meta),
      eligibilityDepsFor: (instance) => this.buildEligibilityDeps(instance),
      summaryProvidersFor: (instance) =>
        buildSummaryProviders(instance, {
          store: this.store,
          instances: this.instances,
          agents: this.agents,
          changes: this.changes,
          peekQueuedMessages: (id) => this.messages.peekQueuedForPass(id),
          summarizeApprovalFeedback: (id) =>
            this.approvals.summarizeFeedbackForPrompt(id),
        }),
      executeApprovedApprovals: async (instanceId) => {
        await this.approvals.executeApprovedForInstance(instanceId);
      },
      writeLock: {
        acquire: (workspaceId, runId) => {
          const result = this.writeLock.acquire(workspaceId, runId, this.nowMs());
          if (result.acquired) {
            this.workspacePasses.set(workspaceId, runId);
            return true;
          }
          return false;
        },
        release: (workspaceId, runId) => {
          this.writeLock.release(workspaceId, runId);
          if (this.workspacePasses.get(workspaceId) === runId) {
            this.workspacePasses.delete(workspaceId);
          }
        },
      },
    };
  }

  private buildEligibilityDeps(instance: InstanceRecord): EligibilityDeps {
    const budgets = this.agents.getBudgets(instance.kindId);
    const rules = this.agents.getEligibilityRules(instance.kindId).map((rule) => ({
      id: rule.namespacedId,
      description: rule.description,
      check: rule.check,
    }));

    return {
      store: this.store,
      instanceId: instance.id,
      workspaceId: instance.workspaceId,
      knownTools: knownToolNamesForKind(this.agents as AgentsService, instance.kindId),
      budgetLimit: (budgetKey) => {
        const def = budgets.find((b) => b.namespacedKey === budgetKey);
        if (!def) {
          return null;
        }
        return { period: def.period, limit: def.default };
      },
      budgetLeft: (budgetKey, period, limit) =>
        this.instances.budgetLeft(instance.id, budgetKey, period, limit),
      isTargetLocked: (task) =>
        this.changes.isTargetLockedForTask(instance.workspaceId, task),
      packRules: rules,
      now: new Date(this.nowMs()),
    };
  }

  private readLoopMeta(instanceId: string): InstanceLoopMeta {
    const doc = this.store.get(INSTANCES_COLLECTION, instanceId);
    const instance = this.instances.get(instanceId);
    const loop = doc?.loop as InstanceLoopMeta | undefined;
    if (!loop && instance) {
      const pendingDiscovery = Boolean(
        this.agents.getDiscoveryTaskSlug(instance.kindId),
      );
      const initial: InstanceLoopMeta = {
        passIntervalMinutes: DEFAULT_PASS_INTERVAL_MINUTES,
        pendingDiscovery,
      };
      this.writeLoopMeta(instanceId, initial);
      return initial;
    }
    return {
      passIntervalMinutes:
        loop?.passIntervalMinutes ?? DEFAULT_PASS_INTERVAL_MINUTES,
      lastPassEndedAt: loop?.lastPassEndedAt,
      pendingDiscovery: loop?.pendingDiscovery,
    };
  }

  private writeLoopMeta(instanceId: string, meta: InstanceLoopMeta): void {
    this.store.patch(INSTANCES_COLLECTION, instanceId, { loop: meta });
  }

  private markInterruptedPasses(): void {
    recoverInterruptedPasses(this.store, this.instances, this.nowMs());
  }

  private async handleSleepWake(): Promise<void> {
    await interruptPassesOnSleepWake({
      store: this.store,
      instances: this.instances,
      sessions: this.sessions,
      tools: this.tools,
      passContext: this.passContext,
      writeLock: this.writeLock,
      activePassInstanceIds: this.activePasses,
      workspacePassRunId: (workspaceId) => this.workspacePasses.get(workspaceId),
      clearWorkspacePass: (workspaceId, runId) => {
        if (this.workspacePasses.get(workspaceId) === runId) {
          this.workspacePasses.delete(workspaceId);
        }
      },
      removeActivePass: (instanceId) => {
        this.activePasses.delete(instanceId);
      },
      nowMs: () => this.nowMs(),
      recheckSessions: () => this.sessions.recheckSessionsAfterWake(),
    });
  }

  /** @internal tests run sleep handling */
  async handleSleepWakeForTests(): Promise<void> {
    await this.handleSleepWake();
  }

  /** Called when a new instance is created */
  onInstanceCreated(instance: InstanceRecord): void {
    const discovery = this.agents.getDiscoveryTaskSlug(instance.kindId);
    this.writeLoopMeta(instance.id, {
      passIntervalMinutes: DEFAULT_PASS_INTERVAL_MINUTES,
      pendingDiscovery: Boolean(discovery),
    });
  }
}