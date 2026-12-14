import { Injectable } from '@nestjs/common';
import type { SessionUpdate } from './acp.types';
import {
  InstanceStreamHub,
  type BufferedStreamEvent,
} from './instance-stream-hub';
import type { InstanceState } from '../instances/instance.types';

@Injectable()
export class InstanceStreamService {
  private readonly hub = new InstanceStreamHub();

  publishSessionUpdate(
    instanceId: string,
    runId: string,
    update: SessionUpdate,
  ): BufferedStreamEvent {
    return this.hub.publish(instanceId, 'session_update', { runId, update });
  }

  publishInstanceState(
    instanceId: string,
    state: InstanceState,
  ): BufferedStreamEvent {
    return this.hub.publish(instanceId, 'instance_state', { state });
  }

  publishQueueChanged(
    instanceId: string,
    queue: Array<{ id: string; text: string; createdAt: string }>,
  ): BufferedStreamEvent {
    return this.hub.publish(instanceId, 'queue_changed', { queue });
  }

  publishUserMessage(
    instanceId: string,
    runId: string,
    text: string,
  ): BufferedStreamEvent {
    return this.hub.publish(instanceId, 'user_message', { runId, text });
  }

  publishViewUpdated(
    instanceId: string,
    view: unknown,
  ): BufferedStreamEvent {
    return this.hub.publish(instanceId, 'view.updated', {
      view: view as Record<string, unknown>,
    });
  }

  subscribe(
    instanceId: string,
    afterEventId: string | undefined,
    onEvent: (event: BufferedStreamEvent) => void,
  ): () => void {
    return this.hub.subscribe(instanceId, afterEventId, onEvent);
  }

  /** @internal unit tests */
  hubForTests(): InstanceStreamHub {
    return this.hub;
  }
}