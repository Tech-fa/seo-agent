import { EventEmitter } from 'node:events';
import { resolve } from 'node:path';
import { resolveAgentBin } from '../../config/app.config';
import { AcpClient, type AcpClientSpawnOptions } from './acp-client';
import type { AcpMcpServerConfig, SessionUpdate } from './acp.types';
import { buildAgentChildEnv } from './agent-child-env';
import {
  decidePermissionFromAcp,
  type PermissionDecisionLogEntry,
  type PermissionPolicyContext,
} from './permission-policy';
import {
  nextRestartDelayMs,
  shouldMarkSessionUnstable,
} from './restart-policy';
import type { TranscriptService } from './transcript.service';

export interface SessionManagerDeps {
  transcript: TranscriptService;
  logPermission: (entry: PermissionDecisionLogEntry) => void;
  onRunFailed: (
    instanceId: string,
    runId: string,
    reason: string,
  ) => void;
  onSessionUnstable: (instanceId: string) => void;
  spawnOptions?: (cwd: string) => AcpClientSpawnOptions;
}

export interface PromptRunResult {
  stopReason: string;
  updates: SessionUpdate[];
}

export interface PromptSettledOutcome {
  stopReason: string;
}

export interface SessionManagerHandle {
  prompt(runId: string, text: string): Promise<PromptRunResult>;
  cancel(): Promise<void>;
  close(): void;
  getEmittedUpdates(): SessionUpdate[];
  isPromptActive(): boolean;
  getActiveRunId(): string | null;
  subscribeUpdates(
    listener: (runId: string, update: SessionUpdate) => void,
  ): () => void;
  onPromptSettled(
    listener: (runId: string, outcome: PromptSettledOutcome) => void,
  ): () => void;
}

interface ActivePrompt {
  runId: string;
  updates: SessionUpdate[];
  reject: (error: Error) => void;
}

export class InstanceSessionManager implements SessionManagerHandle {
  private client: AcpClient | null = null;
  private failureTimestamps: number[] = [];
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private activePrompt: ActivePrompt | null = null;
  private readonly emitter = new EventEmitter();
  private policyCtx: PermissionPolicyContext;
  private connecting: Promise<void> | null = null;

  constructor(
    readonly instanceId: string,
    private readonly workspaceId: string,
    private readonly workspaceRoot: string,
    private readonly deps: SessionManagerDeps,
    private readonly mcpServers:
      | AcpMcpServerConfig[]
      | (() => AcpMcpServerConfig[]) = [],
  ) {
    this.policyCtx = { workspaceRoot: resolve(workspaceRoot) };
  }

  setTrackedPaths(paths: Iterable<string>): void {
    this.policyCtx = {
      ...this.policyCtx,
      trackedPaths: new Set(paths),
    };
  }

  getEmittedUpdates(): SessionUpdate[] {
    return this.activePrompt?.updates ?? [];
  }

  isPromptActive(): boolean {
    return this.activePrompt !== null;
  }

  getActiveRunId(): string | null {
    return this.activePrompt?.runId ?? null;
  }

  subscribeUpdates(
    listener: (runId: string, update: SessionUpdate) => void,
  ): () => void {
    const handler = (update: SessionUpdate) => {
      const runId = this.activePrompt?.runId;
      if (runId) {
        listener(runId, update);
      }
    };
    this.emitter.on('update', handler);
    return () => {
      this.emitter.off('update', handler);
    };
  }

  onPromptSettled(
    listener: (runId: string, outcome: PromptSettledOutcome) => void,
  ): () => void {
    const handler = (payload: {
      runId: string;
      outcome: PromptSettledOutcome;
    }) => {
      listener(payload.runId, payload.outcome);
    };
    this.emitter.on('prompt_settled', handler);
    return () => {
      this.emitter.off('prompt_settled', handler);
    };
  }

  async ensureConnected(): Promise<void> {
    if (this.client?.state === 'ready') {
      return;
    }
    if (this.connecting) {
      return this.connecting;
    }
    this.connecting = this.openClient();
    try {
      await this.connecting;
    } finally {
      this.connecting = null;
    }
  }

  private async openClient(): Promise<void> {
    const cwd = resolve(this.workspaceRoot);
    const spawnOpts =
      this.deps.spawnOptions?.(cwd) ?? defaultSpawnOptions(cwd);
    const client = new AcpClient(spawnOpts);
    client.setHooks({
      onUpdate: (update) => this.handleUpdate(update),
      onPermission: (params) => {
        const decision = decidePermissionFromAcp(params, this.policyCtx);
        this.deps.logPermission({
          recordedAt: new Date().toISOString(),
          instanceId: this.instanceId,
          request: params as unknown as Record<string, unknown>,
          decision,
        });
        return {
          outcome: decision.outcome === 'allow' ? 'allow' : 'deny',
          selectedOptionId: decision.selectedOptionId,
        };
      },
    });
    await client.open(this.resolveMcpServers());
    this.client = client;
  }

  resolveMcpServers(): AcpMcpServerConfig[] {
    return typeof this.mcpServers === 'function'
      ? this.mcpServers()
      : this.mcpServers;
  }

  async prompt(runId: string, text: string): Promise<PromptRunResult> {
    await this.ensureConnected();
    if (!this.client) {
      throw new Error('Session not connected');
    }
    if (this.activePrompt) {
      throw new Error('Prompt already in progress');
    }

    const updates: SessionUpdate[] = [];
    const promptPromise = new Promise<PromptRunResult>((resolve, reject) => {
      this.activePrompt = { runId, updates, reject };
      this.client!
        .prompt(text)
        .then((result) => {
          const outcome = { stopReason: result.stopReason };
          this.emitter.emit('prompt_settled', { runId, outcome });
          resolve({ stopReason: result.stopReason, updates });
        })
        .catch((error: Error) => {
          this.emitter.emit('prompt_settled', {
            runId,
            outcome: { stopReason: 'failed' },
          });
          reject(error);
        })
        .finally(() => {
          this.activePrompt = null;
        });
    });

    try {
      return await promptPromise;
    } catch (error) {
      this.handleSessionFailure(runId, 'session_exited');
      throw error;
    }
  }

  async cancel(): Promise<void> {
    if (this.client?.state === 'ready') {
      await this.client.cancel();
    }
  }

  close(): void {
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    this.client?.close();
    this.client = null;
  }

  private handleUpdate(update: SessionUpdate): void {
    const active = this.activePrompt;
    if (!active) {
      return;
    }
    const runId = active.runId;
    active.updates.push(update);
    this.deps.transcript.append(
      {
        workspaceId: this.workspaceId,
        instanceId: this.instanceId,
        runId,
      },
      update,
    );
    this.emitter.emit('update', update);
  }

  private handleSessionFailure(runId: string, reason: string): void {
    this.deps.onRunFailed(this.instanceId, runId, reason);
    this.client?.close();
    this.client = null;
    const now = Date.now();
    this.failureTimestamps.push(now);
    if (shouldMarkSessionUnstable(this.failureTimestamps, now)) {
      this.deps.onSessionUnstable(this.instanceId);
      return;
    }
    const delay = nextRestartDelayMs(this.failureTimestamps, now);
    if (delay === null) {
      this.deps.onSessionUnstable(this.instanceId);
      return;
    }
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      void this.ensureConnected().catch(() => {
        /* next failure will reschedule */
      });
    }, delay);
  }

  /** @internal test hook to simulate process death during prompt */
  simulateProcessExitDuringPrompt(): void {
    if (!this.activePrompt || !this.client) {
      return;
    }
    this.client.close();
    this.client = null;
  }

  getInitializeAudit(): { cwd: string } | null {
    if (!this.client) {
      return null;
    }
    return { cwd: this.client.spawnedCwd };
  }

  getClient(): AcpClient | null {
    return this.client;
  }
}

function defaultSpawnOptions(cwd: string): AcpClientSpawnOptions {
  return {
    command: resolveAgentBin(),
    args: ['acp'],
    cwd,
    env: buildAgentChildEnv(),
  };
}