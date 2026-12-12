import {
  BadRequestException,
  Injectable,
  NotFoundException,
  OnModuleInit,
  forwardRef,
  Inject,
} from '@nestjs/common';
import { ulid } from 'ulid';
import type { SessionUpdate } from './acp.types';
import type { IAgentSessionService } from './agent-session.service.interface';
import { AgentSessionService } from './agent-session.service';
import { InstanceStreamService } from './instance-stream.service';
import { TranscriptService } from './transcript.service';
import { EventsService } from '../store/events.service';
import { InstancesService } from '../instances/instances.service';
import type { InstanceRecord } from '../instances/instance.types';

export const MAX_QUEUED_MESSAGES = 20;

export interface QueuedMessage {
  id: string;
  text: string;
  createdAt: string;
}

export type SendMessageResult =
  | { status: 'delivered'; runId: string }
  | { status: 'queued'; queue: QueuedMessage[] };

@Injectable()
export class MessagesService implements OnModuleInit {
  private readonly queues = new Map<string, QueuedMessage[]>();
  private readonly draining = new Set<string>();

  constructor(
    private readonly instances: InstancesService,
    @Inject(forwardRef(() => AgentSessionService))
    private readonly sessions: IAgentSessionService,
    private readonly stream: InstanceStreamService,
    private readonly events: EventsService,
    private readonly transcript: TranscriptService,
  ) {}

  onModuleInit(): void {
    this.sessions.registerPromptSettledListener((instanceId) => {
      void this.drainQueue(instanceId);
    });
  }

  getQueue(instanceId: string): QueuedMessage[] {
    return [...(this.queues.get(instanceId) ?? [])];
  }

  /** Messages waiting for the next pass summary (WI-3012). */
  peekQueuedForPass(instanceId: string): QueuedMessage[] {
    return this.getQueue(instanceId);
  }

  async send(
    instanceId: string,
    input: { text: string; cancelPass?: boolean },
  ): Promise<SendMessageResult> {
    const instance = this.instances.get(instanceId);
    if (!instance) {
      throw new NotFoundException({
        code: 'INSTANCE_NOT_FOUND',
        message: 'Instance not found',
      });
    }

    const text = input.text.trim();
    if (!text) {
      throw new BadRequestException({
        code: 'MESSAGE_EMPTY',
        message: 'Message text is required',
      });
    }

    if (
      input.cancelPass &&
      this.sessions.isPromptInProgress(instanceId)
    ) {
      const runId = this.sessions.getActiveRunId(instanceId);
      if (runId) {
        await this.sessions.cancelPrompt(instanceId);
        this.recordRunCancelled(instance, runId);
        this.maybeIdleAfterCancel(instance);
      }
      return this.deliverMessage(instance, text);
    }

    if (this.isPassBusy(instanceId, instance)) {
      this.enqueueMessage(instanceId, text);
      const queue = this.getQueue(instanceId);
      this.stream.publishQueueChanged(instanceId, queue);
      return { status: 'queued', queue };
    }

    return this.deliverMessage(instance, text);
  }

  private isPassBusy(instanceId: string, instance: InstanceRecord): boolean {
    return (
      this.sessions.isPromptInProgress(instanceId) ||
      instance.state.status === 'running'
    );
  }

  private enqueueMessage(instanceId: string, text: string): void {
    const queue = this.queues.get(instanceId) ?? [];
    if (queue.length >= MAX_QUEUED_MESSAGES) {
      throw new BadRequestException({
        code: 'MESSAGE_QUEUE_FULL',
        message: `At most ${MAX_QUEUED_MESSAGES} messages can be queued`,
      });
    }
    queue.push({ id: ulid(), text, createdAt: new Date().toISOString() });
    this.queues.set(instanceId, queue);
  }

  private async deliverMessage(
    instance: InstanceRecord,
    text: string,
    options?: { waitForPrompt?: boolean },
  ): Promise<SendMessageResult> {
    const runId = ulid();
    this.recordUserMessage(instance, runId, text);
    if (options?.waitForPrompt) {
      await this.runChatPrompt(instance.id, runId, text);
    } else {
      void this.runChatPrompt(instance.id, runId, text);
    }
    return { status: 'delivered', runId };
  }

  private recordUserMessage(
    instance: InstanceRecord,
    runId: string,
    text: string,
  ): void {
    const recordedAt = new Date().toISOString();
    const update: SessionUpdate = {
      sessionUpdate: 'user_message',
      content: { type: 'text', text },
    };
    this.transcript.append(
      {
        workspaceId: instance.workspaceId,
        instanceId: instance.id,
        runId,
      },
      update,
      recordedAt,
    );
    this.stream.publishUserMessage(instance.id, runId, text);
  }

  private async runChatPrompt(
    instanceId: string,
    runId: string,
    text: string,
  ): Promise<void> {
    try {
      await this.sessions.prompt(instanceId, runId, text);
    } catch {
      /* run.failed recorded by session layer */
    }
  }

  private async drainQueue(instanceId: string): Promise<void> {
    if (this.draining.has(instanceId)) {
      return;
    }
    if (this.sessions.isPromptInProgress(instanceId)) {
      return;
    }
    const instance = this.instances.get(instanceId);
    if (!instance) {
      return;
    }

    this.draining.add(instanceId);
    try {
      while (true) {
        const queue = this.queues.get(instanceId) ?? [];
        if (queue.length === 0) {
          break;
        }
        const next = queue.shift()!;
        this.queues.set(instanceId, queue);
        this.stream.publishQueueChanged(instanceId, queue);
        await this.deliverMessage(instance, next.text, { waitForPrompt: true });
        if (this.sessions.isPromptInProgress(instanceId)) {
          break;
        }
      }
    } finally {
      this.draining.delete(instanceId);
    }
  }

  private recordRunCancelled(instance: InstanceRecord, runId: string): void {
    this.events.record(
      {
        workspaceId: instance.workspaceId,
        instanceId: instance.id,
      },
      'run.cancelled',
      { runId },
    );
  }

  private maybeIdleAfterCancel(instance: InstanceRecord): void {
    if (instance.state.status === 'running') {
      const updated = this.instances.transitionState(instance.id, {
        status: 'idle',
      });
      this.stream.publishInstanceState(instance.id, updated.state);
    }
  }
}