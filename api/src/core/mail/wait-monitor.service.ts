import {
  forwardRef,
  Inject,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { BrowserService } from '../browser/browser.service';
import { detectLoginWall } from '../browser/login-wall';
import { INSTANCES_COLLECTION } from '../instances/instance.types';
import { toInstanceRecord } from '../instances/instance.mapper';
import { InstancesService } from '../instances/instances.service';
import { StoreService } from '../store/store.service';
import { WaitAlertsService } from './wait-alerts.service';
import { BROWSER_WAIT_REASONS } from './wait-episode';

const CHECK_INTERVAL_MS = 5 * 60 * 1000;

@Injectable()
export class WaitMonitorService implements OnModuleInit, OnModuleDestroy {
  private timer: ReturnType<typeof setInterval> | null = null;
  private checkIntervalMs = CHECK_INTERVAL_MS;

  constructor(
    private readonly store: StoreService,
    @Inject(forwardRef(() => InstancesService))
    private readonly instances: InstancesService,
    private readonly browser: BrowserService,
    private readonly waitAlerts: WaitAlertsService,
  ) {}

  /** @internal Tests use a shorter interval and manual ticks. */
  configureForTests(input: { intervalMs?: number }): void {
    if (input.intervalMs !== undefined) {
      this.checkIntervalMs = input.intervalMs;
    }
  }

  onModuleInit(): void {
    this.timer = setInterval(() => {
      void this.tick();
    }, this.checkIntervalMs);
    if (this.timer && typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(): Promise<void> {
    for (const doc of this.store.find(INSTANCES_COLLECTION, {})) {
      const instance = toInstanceRecord(doc);
      if (instance.state.status !== 'waiting') {
        continue;
      }
      if (!BROWSER_WAIT_REASONS.has(instance.state.reason)) {
        continue;
      }
      try {
        const snap = await this.browser.read(instance.workspaceId);
        const wall = detectLoginWall(snap.url, snap.html);
        if (wall.kind === 'none') {
          this.instances.resumeFromWait(instance.id, 'auto_cleared');
        }
      } catch {
        /* Chrome may be closed; try again on the next tick */
      }
    }
  }

  /** @internal Exposed for unit tests. */
  async checkInstance(instanceId: string): Promise<void> {
    const instance = this.instances.get(instanceId);
    if (!instance || instance.state.status !== 'waiting') {
      return;
    }
    if (!BROWSER_WAIT_REASONS.has(instance.state.reason)) {
      return;
    }
    const snap = await this.browser.read(instance.workspaceId);
    const wall = detectLoginWall(snap.url, snap.html);
    if (wall.kind === 'none') {
      this.instances.resumeFromWait(instanceId, 'auto_cleared');
    } else {
      this.waitAlerts.notifyWallSeenAgain(instanceId);
    }
  }
}