import {
  forwardRef,
  Inject,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { LISTEN_HOST, resolvePort } from '../../config/app.config';
import { LoggingService } from '../../logging/logging.service';
import { AgentsService } from '../agents/agents.service';
import { EventsService } from '../store/events.service';
import { StoreService } from '../store/store.service';
import { WorkspacesService } from '../workspaces/workspaces.service';
import type { IWorkspacesService } from '../workspaces/workspaces.service.interface';
import { MailService } from './mail.service';
import { buildWeeklySummary } from './weekly-summary-content';
import {
  dueWeek,
  readWeeklySummaryState,
  writeWeeklySummaryState,
} from './weekly-summary-schedule';

const CHECK_INTERVAL_MS = 60_000;
const RETRY_AFTER_MS = 15 * 60_000;

/** Errors for a connection that was never made. */
const NOT_CONNECTED = ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED'];

/** Google refused the email or was never reached. After any other error it may have been sent. */
function wasNotSent(error: unknown): boolean {
  const { status, code } = error as { status?: number; code?: string };
  return status ? status < 500 && status !== 408 : NOT_CONNECTED.includes(code ?? '');
}

@Injectable()
export class WeeklySummaryService implements OnModuleInit, OnModuleDestroy {
  private timer: ReturnType<typeof setInterval> | null = null;
  private busy = false;
  private retryAtMs = 0;

  constructor(
    private readonly store: StoreService,
    private readonly events: EventsService,
    private readonly agents: AgentsService,
    @Inject(forwardRef(() => WorkspacesService))
    private readonly workspaces: Pick<IWorkspacesService, 'list'>,
    private readonly mail: MailService,
    private readonly logging: LoggingService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.sendIfDue(new Date()), CHECK_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
  }

  /** Never throws: it runs in a timer, where an error ends the app. */
  async sendIfDue(now: Date): Promise<void> {
    if (this.busy || now.getTime() < this.retryAtMs) {
      return;
    }
    this.busy = true;
    try {
      const week = dueWeek(this.store, now);
      if (week) {
        await this.sendForWeek(week, now);
      }
    } catch (error) {
      this.retryAtMs = now.getTime() + RETRY_AFTER_MS;
      const cause = error as Error;
      this.logging.logError(`Problem with the weekly summary: ${cause.message}`, cause);
    } finally {
      this.busy = false;
    }
  }

  private async sendForWeek(week: string, now: Date): Promise<void> {
    const state = readWeeklySummaryState(this.store);
    const { subject, body } = await buildWeeklySummary(
      {
        store: this.store,
        events: this.events,
        agents: this.agents,
        workspaces: this.workspaces,
        onPackError: (kindId, error) =>
          this.logging.logError(`Weekly summary of ${kindId}: ${error.message}`, error),
      },
      new Date(state.coveredUntil!),
      now,
    );
    const footer = [
      `Open the console: http://${LISTEN_HOST}:${resolvePort()}/`,
      'You can turn this email off under Settings.',
    ].join('\n');

    try {
      // The week counts as done from just before the sending, so nothing that happens after it, not even
      // a crash, can send the email twice.
      await this.mail.sendToOwner({ subject, body: `${body}\n\n${footer}` }, () =>
        this.updateState({ lastWeek: week }),
      );
    } catch (error) {
      if (wasNotSent(error)) {
        this.updateState({ lastWeek: state.lastWeek });
      }
      throw error;
    }
    this.updateState({ coveredUntil: now.toISOString() });
  }

  private updateState(patch: ReturnType<typeof readWeeklySummaryState>): void {
    writeWeeklySummaryState(this.store, {
      ...readWeeklySummaryState(this.store),
      ...patch,
    });
  }
}
