export interface StreamEventData {
  type: string;
  [key: string]: unknown;
}

export interface BufferedStreamEvent {
  id: string;
  type: string;
  data: StreamEventData;
}

const MAX_BUFFER_PER_INSTANCE = 500;

/** In-memory SSE buffer with Last-Event-ID resume (D1). */
export class InstanceStreamHub {
  private readonly seq = new Map<string, number>();
  private readonly buffers = new Map<string, BufferedStreamEvent[]>();
  private readonly listeners = new Map<
    string,
    Set<(event: BufferedStreamEvent) => void>
  >();

  publish(
    instanceId: string,
    type: string,
    data: Omit<StreamEventData, 'type'>,
  ): BufferedStreamEvent {
    const next = (this.seq.get(instanceId) ?? 0) + 1;
    this.seq.set(instanceId, next);
    const event: BufferedStreamEvent = {
      id: String(next),
      type,
      data: { type, ...data },
    };
    const buffer = this.buffers.get(instanceId) ?? [];
    buffer.push(event);
    if (buffer.length > MAX_BUFFER_PER_INSTANCE) {
      buffer.shift();
    }
    this.buffers.set(instanceId, buffer);
    for (const listener of this.listeners.get(instanceId) ?? []) {
      listener(event);
    }
    return event;
  }

  subscribe(
    instanceId: string,
    afterEventId: string | undefined,
    onEvent: (event: BufferedStreamEvent) => void,
  ): () => void {
    const set = this.listeners.get(instanceId) ?? new Set();
    set.add(onEvent);
    this.listeners.set(instanceId, set);

    const buffer = this.buffers.get(instanceId) ?? [];
    let startIdx = 0;
    if (afterEventId) {
      const idx = buffer.findIndex((e) => e.id === afterEventId);
      startIdx = idx >= 0 ? idx + 1 : buffer.length;
    }
    for (let i = startIdx; i < buffer.length; i++) {
      onEvent(buffer[i]!);
    }

    return () => {
      set.delete(onEvent);
      if (set.size === 0) {
        this.listeners.delete(instanceId);
      }
    };
  }

  /** @internal tests */
  bufferSnapshot(instanceId: string): BufferedStreamEvent[] {
    return [...(this.buffers.get(instanceId) ?? [])];
  }
}