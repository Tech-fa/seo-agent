import { vi } from 'vitest';

export class EventSourceMock {
  static instances: EventSourceMock[] = [];

  url: string;
  onmessage: ((event: MessageEvent) => void) | null = null;
  listeners = new Map<string, (event: MessageEvent) => void>();

  constructor(url: string) {
    this.url = url;
    EventSourceMock.instances.push(this);
  }

  addEventListener(type: string, listener: (event: MessageEvent) => void): void {
    this.listeners.set(type, listener);
  }

  close(): void {
    const index = EventSourceMock.instances.indexOf(this);
    if (index >= 0) {
      EventSourceMock.instances.splice(index, 1);
    }
  }
}

export function stubEventSource(): void {
  EventSourceMock.instances = [];
  vi.stubGlobal('EventSource', EventSourceMock);
}