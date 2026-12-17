import {
  Inject,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  forwardRef,
} from '@nestjs/common';
import { ConnectionsService } from '../connections/connections.service';
import type { IConnectionsService } from '../connections/connections.service.interface';
import { InstancesService } from '../instances/instances.service';
import type { IInstancesService } from '../instances/instances.service.interface';
import { EventsService } from '../store/events.service';
import { StoreService } from '../store/store.service';
import type { PackJobContext } from '../sdk/pack-types';
import { AgentsService } from './agents.service';
import { cronMatches, cronRunKey } from './cron-match';

const CRON_TICK_MS = 60_000;

@Injectable()
export class PackJobsService implements OnModuleInit, OnModuleDestroy {
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly cronDedupe = new Set<string>();

  constructor(
    private readonly store: StoreService,
    private readonly events: EventsService,
    private readonly agents: AgentsService,
    @Inject(forwardRef(() => ConnectionsService))
    private readonly connections: IConnectionsService,
    @Inject(forwardRef(() => InstancesService))
    private readonly instances: IInstancesService,
  ) {}

  onModuleInit(): void {
    void this.runJobs({ trigger: 'startup' });
    this.timer = setInterval(() => {
      void this.runJobs({ trigger: 'cron' });
    }, CRON_TICK_MS);
    if (this.timer && typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
  }

  /** @internal tests invoke jobs without waiting for the scheduler. */
  async runJobsForTests(trigger: 'startup' | 'cron'): Promise<void> {
    await this.runJobs({ trigger });
  }

  private jobContext(trigger: 'startup' | 'cron'): PackJobContext {
    return {
      store: this.store,
      events: this.events,
      connections: this.connections,
      instances: this.instances,
      jobTrigger: trigger,
    };
  }

  private async runJobs(input: {
    trigger: 'startup' | 'cron';
  }): Promise<void> {
    const now = new Date();
    const ctx = this.jobContext(input.trigger);
    for (const kind of this.agents.listKinds()) {
      const registered = this.agents.getRegistered(kind.id);
      if (!registered || !kind.enabled) {
        continue;
      }
      for (const job of registered.contributions.jobs) {
        if (input.trigger === 'cron') {
          if (!cronMatches(job.schedule, now)) {
            continue;
          }
          const key = cronRunKey(job.namespacedId, job.schedule, now);
          if (this.cronDedupe.has(key)) {
            continue;
          }
          this.cronDedupe.add(key);
        }
        try {
          await job.run(ctx);
        } catch {
          // Pack jobs must not take down the platform; errors are per-pack.
        }
      }
    }
  }
}