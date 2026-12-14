import { ulid } from 'ulid';
import { namespaceTaskId } from '../agents/namespacing';
import type { IAgentSessionService } from '../agent-session/agent-session.service.interface';
import { INSTANCES_COLLECTION, type InstanceRecord } from '../instances/instance.types';
import type { IInstancesService } from '../instances/instances.service.interface';
import type { TaskRecord } from '../tasks/task.types';
import type { IStoreService } from '../store/store.service.interface';
import { PassContextStore } from '../tools/pass-context.store';
import type { IToolsService } from '../tools/tools.service.interface';
import { RUNS_COLLECTION } from '../tools/builtin-tools';
import { WORKSPACES_COLLECTION } from '../workspaces/workspace.types';
import { evaluateEligibility, type EligibilityDeps } from './eligibility';
import { buildPassPrompt } from './prompt-builder';
import type { InstanceLoopMeta, PlatformLoopConfig, SummaryProviderEntry } from './loop.types';

export interface PassRunnerDeps {
  store: IStoreService;
  instances: IInstancesService;
  sessions: IAgentSessionService;
  tools: IToolsService;
  passContext: PassContextStore;
  executeApprovedApprovals?: (instanceId: string) => Promise<void>;
  eligibilityDepsFor: (instance: InstanceRecord) => EligibilityDeps;
  summaryProvidersFor: (instance: InstanceRecord) => SummaryProviderEntry[];
  rolePromptFor: (kindId: string) => string;
  writeLock: {
    acquire: (workspaceId: string, runId: string) => boolean;
    release: (workspaceId: string, runId: string) => void;
  };
  platformConfig: PlatformLoopConfig;
  getLoopMeta: (instanceId: string) => InstanceLoopMeta;
  setLoopMeta: (instanceId: string, meta: InstanceLoopMeta) => void;
  discoveryTaskId: (kindId: string) => string | undefined;
  listTasksForKind: (kindId: string) => TaskRecord[];
  nowMs: () => number;
}

export interface PassResult {
  runId: string;
  outcome: string;
}

export class PassRunner {
  constructor(private readonly deps: PassRunnerDeps) {}

  private activeTimeout: ReturnType<typeof setTimeout> | null = null;

  async runPass(instance: InstanceRecord): Promise<PassResult> {
    const runId = ulid();
    const workspaceId = instance.workspaceId;

    this.deps.store.put(RUNS_COLLECTION, {
      id: runId,
      workspaceId,
      instanceId: instance.id,
      startedAt: new Date(this.deps.nowMs()).toISOString(),
      toolCalls: [],
    });

    if (!this.deps.writeLock.acquire(workspaceId, runId)) {
      return this.finish(instance, runId, {
        outcome: 'no_op',
        summary: 'write_lock_busy',
      });
    }

    try {
      if (this.deps.executeApprovedApprovals) {
        await this.deps.executeApprovedApprovals(instance.id);
      }

      const loopMeta = this.deps.getLoopMeta(instance.id);
      const discoverySlug = this.deps.discoveryTaskId(instance.kindId);
      const discoveryTaskId =
        discoverySlug !== undefined
          ? namespaceTaskId(instance.kindId, discoverySlug)
          : undefined;

      if (loopMeta.pendingDiscovery && discoveryTaskId) {
        return await this.runDiscoveryPass(instance, runId, discoveryTaskId);
      }

      const eligibility = evaluateEligibility(
        this.deps.listTasksForKind(instance.kindId),
        this.deps.eligibilityDepsFor(instance),
      );
      const eligible = eligibility
        .filter((row) => row.eligible)
        .map((row) => row.task);

      if (eligible.length === 0) {
        return this.finish(instance, runId, {
          outcome: 'no_op',
          summary: 'No eligible tasks',
        });
      }

      return await this.runChoicePass(instance, runId, eligible);
    } finally {
      if (this.activeTimeout) {
        clearTimeout(this.activeTimeout);
        this.activeTimeout = null;
      }
      this.deps.writeLock.release(workspaceId, runId);
      this.deps.tools.endTurn(instance.id);
      this.deps.passContext.clear(instance.id);
    }
  }

  private async runChoicePass(
    instance: InstanceRecord,
    runId: string,
    eligible: TaskRecord[],
  ): Promise<PassResult> {
    const choicePrompt = await buildPassPrompt({
      rolePrompt: this.deps.rolePromptFor(instance.kindId),
      eligibleTasks: eligible,
      store: this.deps.store,
      instanceId: instance.id,
      providers: this.deps.summaryProvidersFor(instance),
    });

    this.deps.tools.beginPass(instance.id, runId, ['task.choose']);
    const choicePromise = this.deps.passContext.beginChoice(
      instance.id,
      runId,
      eligible.map((task) => task.id),
    );

    this.deps.instances.transitionState(instance.id, {
      status: 'running',
      taskId: 'choosing',
    });

    this.deps.store.patch(RUNS_COLLECTION, runId, { choicePrompt });
    this.scheduleTimeout(instance.id, runId);
    await this.deps.sessions.prompt(instance.id, runId, choicePrompt);
    const choice = await choicePromise;

    if (!choice.ok) {
      return this.finish(instance, runId, {
        outcome: 'failed',
        failureReason: choice.code,
        summary: choice.message,
      });
    }

    this.deps.store.patch(RUNS_COLLECTION, runId, {
      taskId: choice.taskId,
      reason: choice.reason,
    });

    const task = eligible.find((row) => row.id === choice.taskId);
    if (!task) {
      return this.finish(instance, runId, {
        outcome: 'failed',
        failureReason: 'task_missing',
        summary: 'Chosen task not found',
      });
    }

    return this.runTaskPhase(instance, runId, task);
  }

  private async runDiscoveryPass(
    instance: InstanceRecord,
    runId: string,
    taskId: string,
  ): Promise<PassResult> {
    const task = this.deps
      .listTasksForKind(instance.kindId)
      .find((row) => row.id === taskId);
    if (!task) {
      return this.finish(instance, runId, {
        outcome: 'failed',
        failureReason: 'discovery_task_missing',
        summary: 'Discovery task not found',
      });
    }

    this.deps.setLoopMeta(instance.id, {
      ...this.deps.getLoopMeta(instance.id),
      pendingDiscovery: false,
    });
    this.deps.store.patch(RUNS_COLLECTION, runId, {
      taskId,
      reason: 'discovery_first_pass',
    });
    return this.runTaskPhase(instance, runId, task);
  }

  private async runTaskPhase(
    instance: InstanceRecord,
    runId: string,
    task: TaskRecord,
  ): Promise<PassResult> {
    this.deps.tools.beginPass(instance.id, runId, [...(task.allowedTools ?? [])]);
    this.deps.passContext.markTaskPhase(instance.id);
    const passCtx = this.deps.passContext.get(instance.id);
    const workspace = this.deps.store.get(WORKSPACES_COLLECTION, instance.workspaceId);
    if (passCtx && workspace?.realPath) {
      passCtx.workspacePath = String(workspace.realPath);
      passCtx.publishBranch = String(workspace.publishBranch || 'main');
      passCtx.buildCommand = String(workspace.buildCommand ?? '');
      passCtx.originUrl =
        workspace.gitOrigin != null ? String(workspace.gitOrigin) : null;
      passCtx.taskId = task.id;
    }
    const current = this.deps.instances.get(instance.id);
    if (current?.state.status === 'running') {
      this.deps.store.patch(INSTANCES_COLLECTION, instance.id, {
        state: { status: 'running', taskId: task.id },
      });
    } else {
      this.deps.instances.transitionState(instance.id, {
        status: 'running',
        taskId: task.id,
      });
    }

    const instructionPrompt = [
      `# Task: ${task.name} (${task.id})`,
      task.instructions,
      task.doneLooksLike ? `## Done looks like\n${task.doneLooksLike}` : '',
      'When finished, call run.report with outcome and summary.',
    ]
      .filter(Boolean)
      .join('\n\n');

    this.deps.store.patch(RUNS_COLLECTION, runId, { taskPrompt: instructionPrompt });
    this.scheduleTimeout(instance.id, runId);
    await this.deps.sessions.prompt(instance.id, runId, instructionPrompt);

    if (this.deps.passContext.consumeNeedsApproval(instance.id)) {
      return this.finish(instance, runId, {
        outcome: 'needs_approval',
        summary: 'Waiting for approval',
      });
    }

    const run = this.deps.store.get(RUNS_COLLECTION, runId);
    return this.finish(instance, runId, {
      outcome: String(run?.outcome ?? 'done'),
      summary: run?.summary ? String(run.summary) : undefined,
    });
  }

  private scheduleTimeout(instanceId: string, runId: string): void {
    const timeoutMs = this.deps.platformConfig.passTimeoutMinutes * 60_000;
    this.activeTimeout = setTimeout(() => {
      void this.deps.sessions.cancelPrompt(instanceId).then(() => {
        this.deps.passContext.failChoice(
          instanceId,
          'timeout',
          'Pass timed out',
        );
        this.deps.store.patch(RUNS_COLLECTION, runId, {
          outcome: 'failed',
          failureReason: 'timeout',
        });
      });
    }, timeoutMs);
    if (this.activeTimeout && typeof this.activeTimeout.unref === 'function') {
      this.activeTimeout.unref();
    }
  }

  private finish(
    instance: InstanceRecord,
    runId: string,
    patch: {
      outcome: string;
      summary?: string;
      failureReason?: string;
    },
  ): PassResult {
    const endedAt = new Date(this.deps.nowMs()).toISOString();
    this.deps.store.patch(RUNS_COLLECTION, runId, {
      ...patch,
      endedAt,
    });
    const current = this.deps.instances.get(instance.id);
    if (current && current.state.status !== 'idle') {
      this.deps.instances.transitionState(instance.id, { status: 'idle' });
    }
    const loop = this.deps.getLoopMeta(instance.id);
    const keepDiscovery =
      loop.pendingDiscovery &&
      (patch.outcome === 'no_op' || patch.failureReason === 'write_lock_busy');
    this.deps.setLoopMeta(instance.id, {
      ...loop,
      lastPassEndedAt: endedAt,
      pendingDiscovery: keepDiscovery ? true : false,
    });
    return { runId, outcome: patch.outcome };
  }
}