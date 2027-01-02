import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { ulid } from 'ulid';
import { LISTEN_HOST, resolvePort } from '../../config/app.config';
import { LoggingService } from '../../logging/logging.service';
import {
  INSTANCES_COLLECTION,
  type InstanceRecord,
  type InstanceState,
} from '../instances/instance.types';
import { toInstanceRecord } from '../instances/instance.mapper';
import { StoreService } from '../store/store.service';
import type { IWorkspacesService } from '../workspaces/workspaces.service.interface';
import { MailService } from './mail.service';
import {
  isAlertableWait,
  type WaitEpisode,
} from './wait-episode';

@Injectable()
export class WaitAlertsService {
  constructor(
    private readonly store: StoreService,
    private readonly mail: MailService,
    @Inject(forwardRef(() => WorkspacesService))
    private readonly workspaces: Pick<IWorkspacesService, 'get'>,
    private readonly logging: LoggingService,
  ) {}

  /** Never throws: nobody waits for it, and an unhandled error ends the app. */
  async onEnterWaiting(
    previous: InstanceState,
    next: InstanceState,
    instance: InstanceRecord,
  ): Promise<void> {
    try {
      await this.alertOnce(previous, next, instance);
    } catch (error) {
      const cause = error as Error;
      this.logging.logError(`Could not send the alert for ${instance.id}: ${cause.message}`, cause);
    }
  }

  private async alertOnce(
    previous: InstanceState,
    next: InstanceState,
    instance: InstanceRecord,
  ): Promise<void> {
    if (!isAlertableWait(next)) {
      return;
    }
    const doc = this.store.get(INSTANCES_COLLECTION, instance.id);
    const episode = (doc?.waitEpisode ?? null) as WaitEpisode | null;
    const sameEpisode =
      previous.status === 'waiting' &&
      episode &&
      episode.reason === next.reason &&
      previous.reason === next.reason;

    let nextEpisode: WaitEpisode;
    if (sameEpisode && episode) {
      nextEpisode = episode;
    } else {
      nextEpisode = {
        id: ulid(),
        reason: next.reason,
        alertSent: false,
        startedAt: new Date().toISOString(),
      };
      this.store.patch(INSTANCES_COLLECTION, instance.id, {
        waitEpisode: nextEpisode,
      });
    }

    if (nextEpisode.alertSent) {
      return;
    }

    const workspace = this.workspaces.get(instance.workspaceId);
    const port = resolvePort();
    const consoleUrl = `http://${LISTEN_HOST}:${port}/instances/${instance.id}`;
    const whatToDo = this.whatToDoFor(next.reason);

    const sent = await this.mail.sendHumanAlert({
      instanceId: instance.id,
      workspaceId: instance.workspaceId,
      instanceLabel: instance.kindId,
      workspaceName: workspace?.name ?? instance.workspaceId,
      reason: next.reason,
      detail: next.detail,
      consoleUrl,
      whatToDo,
    });

    if (sent) {
      this.store.patch(INSTANCES_COLLECTION, instance.id, {
        waitEpisode: { ...nextEpisode, alertSent: true },
      });
    }
  }

  clearWaitEpisode(instanceId: string): void {
    this.store.patch(INSTANCES_COLLECTION, instanceId, { waitEpisode: null });
  }

  notifyWallSeenAgain(instanceId: string): void {
    const instance = toInstanceRecord(
      this.store.get(INSTANCES_COLLECTION, instanceId)!,
    );
    if (instance.state.status !== 'waiting') {
      return;
    }
    void this.onEnterWaiting(instance.state, instance.state, instance);
  }

  private whatToDoFor(reason: string): string {
    switch (reason) {
      case 'login':
        return 'Sign in to the workspace Chrome profile, then press Resume on the instance.';
      case 'second_factor':
        return 'Complete second-factor sign-in in Chrome, then press Resume.';
      case 'captcha':
        return 'Solve the captcha in Chrome, then press Resume.';
      case 'reconnect':
        return 'Reconnect Google under Settings → Connections, then Resume waiting instances.';
      case 'needsYou':
        return 'Open the instance in the console, read the urgent question, reply or fix the blocker, then Resume.';
      case 'session_unstable':
        return 'Check the agent session in the console; restart or fix the underlying issue, then Resume.';
      case 'no_property':
        return 'Give the connected Google account access to the property in Search Console, or correct the property in the settings of the instance. The next daily pull then ends the wait.';
      default:
        return 'Open the instance in the console and Resume when the blocker is cleared.';
    }
  }
}