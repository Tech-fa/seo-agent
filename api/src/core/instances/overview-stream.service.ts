import { Injectable } from '@nestjs/common';
import {
  InstanceStreamHub,
  type BufferedStreamEvent,
} from '../agent-session/instance-stream-hub';
import type { InstanceOverviewCard } from './overview.types';

const OVERVIEW_STREAM_KEY = '__overview__';

@Injectable()
export class OverviewStreamService {
  private readonly hub = new InstanceStreamHub();

  publishSnapshot(workspaces: unknown): BufferedStreamEvent {
    return this.hub.publish(OVERVIEW_STREAM_KEY, 'overview_snapshot', {
      workspaces,
    });
  }

  publishInstanceUpdated(card: InstanceOverviewCard): BufferedStreamEvent {
    return this.hub.publish(OVERVIEW_STREAM_KEY, 'instance_updated', {
      instance: card,
    });
  }

  subscribe(
    afterEventId: string | undefined,
    onEvent: (event: BufferedStreamEvent) => void,
  ): () => void {
    return this.hub.subscribe(OVERVIEW_STREAM_KEY, afterEventId, onEvent);
  }

  /** @internal tests */
  hubForTests(): InstanceStreamHub {
    return this.hub;
  }
}