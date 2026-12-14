import {
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ChangesService } from './changes.service';

const LIFECYCLE_INTERVAL_MS = 15 * 60 * 1000;

@Injectable()
export class ChangesLifecycleService implements OnModuleInit, OnModuleDestroy {
  private timer: ReturnType<typeof setInterval> | null = null;
  private intervalMs = LIFECYCLE_INTERVAL_MS;

  constructor(private readonly changes: ChangesService) {}

  /** @internal specs use shorter interval and manual ticks. */
  configureForTests(input: { intervalMs?: number }): void {
    if (input.intervalMs !== undefined) {
      this.intervalMs = input.intervalMs;
    }
  }

  onModuleInit(): void {
    void this.changes.runLifecyclePass();
    this.timer = setInterval(() => {
      void this.changes.runLifecyclePass();
    }, this.intervalMs);
    if (this.timer && typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
  }
}