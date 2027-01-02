import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentsService } from '../agents/agents.service';
import { listSchedulerCandidates } from '../loop/scheduler';
import { EventsService } from '../store/events.service';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import { toWorkspaceRecord } from '../workspaces/workspace.mapper';
import { INSTANCES_COLLECTION } from '../instances/instance.types';
import { ConnectionsService } from '../connections/connections.service';
import { InstancesService } from '../instances/instances.service';
import type { IGmailClient } from './gmail-client';
import { MailService } from './mail.service';
import { ContactsService } from './contacts.service';
import { WaitAlertsService } from './wait-alerts.service';
import { WaitMonitorService } from './wait-monitor.service';
import { PLATFORM_CONFIG_COLLECTION, PLATFORM_CONFIG_ID } from '../loop/loop.types';
describe('wait alerts (AC-1, AC-2)', () => {
  let dir: string;
  let store: StoreService;
  let instances: InstancesService;
  let mail: MailService;
  let waitMonitor: WaitMonitorService;
  let sendCount: number;
  let gmail: IGmailClient;
  let logError: jest.Mock;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'mail-alerts-'));
    const sqlite = new SqliteStore(join(dir, 'store.sqlite'));
    store = new StoreService();
    store.attachForTests(sqlite);
    const events = new EventsService();
    events.attachForTests(sqlite);

    const agents = new AgentsService(store);
    const connectionsStub: {
      transitionState: InstancesService['transitionState'];
    } = {
      transitionState: () => {
        throw new Error('instances not ready');
      },
    };
    const connections = new ConnectionsService(
      store,
      agents,
      connectionsStub as never,
    );
    connections.configureForTests({ appHome: join(dir, 'app-home') });
    mkdirSync(join(dir, 'app-home'), { recursive: true });

    const workspaces = {
      get: (id: string) => {
        const doc = store.get('workspaces', id);
        return doc ? toWorkspaceRecord(doc) : null;
      },
    };

    instances = new InstancesService(
      store,
      events,
      workspaces as never,
      agents,
      connections,
    );
    connectionsStub.transitionState = (id, state) =>
      instances.transitionState(id, state);

    mail = new MailService(connections, store, events, new ContactsService(store, agents));
    sendCount = 0;
    gmail = {
      sendRaw: async () => {
        sendCount += 1;
        return { id: `msg-${sendCount}` };
      },
      getProfileEmail: async () => 'owner@example.com',
    };
    mail.setGmailClientForTests(gmail);

    logError = jest.fn();
    const waitAlerts = new WaitAlertsService(store, mail, workspaces, { logError } as never);
    (instances as unknown as { waitAlerts: WaitAlertsService }).waitAlerts =
      waitAlerts;

    const browser = {
      read: async () =>
        ({ url: 'https://app.example/', html: '<html>ok</html>', title: 'ok', text: 'ok', links: [], forms: [] }),
    } as never;
    waitMonitor = new WaitMonitorService(store, instances, browser, waitAlerts);

    store.put(PLATFORM_CONFIG_COLLECTION, {
      id: PLATFORM_CONFIG_ID,
      alertEmail: 'alerts@example.com',
    });
    store.put('workspaces', {
      id: 'ws-1',
      name: 'Foures',
      path: dir,
      realPath: dir,
      state: 'active',
    });
    store.put(INSTANCES_COLLECTION, {
      id: 'inst-wait',
      workspaceId: 'ws-1',
      kindId: 'seo',
      settings: {},
      state: { status: 'idle' },
      profile: {},
      budgetCounters: {},
    });
    store.put(INSTANCES_COLLECTION, {
      id: 'inst-other',
      workspaceId: 'ws-1',
      kindId: 'seo',
      settings: {},
      state: { status: 'idle' },
      profile: {},
      budgetCounters: {},
    });
  });

  async function flushAlerts(): Promise<void> {
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
  }

  it('does not send an email again after a server error, as it may have gone out', async () => {
    gmail.sendRaw = jest.fn().mockRejectedValue({ status: 503 });

    await expect(mail.sendTestAlert()).rejects.toEqual({ status: 503 });
    expect(gmail.sendRaw).toHaveBeenCalledTimes(1);
  });

  it('tells the owner once that an agent has no access to its property', async () => {
    gmail.sendRaw = jest.fn().mockResolvedValue({ id: 'msg' });

    instances.transitionState('inst-wait', { status: 'waiting', reason: 'no_property' });
    await flushAlerts();

    expect(gmail.sendRaw).toHaveBeenCalledTimes(1);
  });

  it('logs an alert that cannot be sent, as an unhandled error would end the app', async () => {
    gmail.sendRaw = jest.fn().mockRejectedValue(new Error('no mail today'));

    instances.transitionState('inst-wait', { status: 'waiting', reason: 'no_property' });
    await flushAlerts();

    expect(logError).toHaveBeenCalledWith(expect.stringContaining('no mail today'), expect.any(Error));
  });

  it('AC-1: sends exactly one alert when the login wall is seen again in the same wait', async () => {
    instances.transitionState('inst-wait', {
      status: 'waiting',
      reason: 'login',
      detail: 'https://accounts.google.com/',
    });
    await flushAlerts();
    expect(sendCount).toBe(1);

    await waitMonitor.checkInstance('inst-wait');
    await waitMonitor.checkInstance('inst-wait');
    await waitMonitor.checkInstance('inst-wait');
    expect(sendCount).toBe(1);
  });

  it('AC-2: resume clears wait and a later wall sends a fresh alert; other instances stay eligible', async () => {
    instances.transitionState('inst-wait', {
      status: 'waiting',
      reason: 'login',
      detail: 'https://accounts.google.com/',
    });
    await flushAlerts();
    expect(sendCount).toBe(1);

    const candidatesWhileWaiting = listSchedulerCandidates({
      listInstances: () => instances.list(),
      getWorkspace: (id) => store.get('workspaces', id) as never,
      getLoopMeta: () => ({}),
      isKindEnabled: () => true,
      isWriteLockFree: () => true,
      hasWorkspaceActivePass: () => false,
      activePassCount: () => 0,
      maxConcurrentPasses: 1,
      nowMs: () => Date.now(),
    });
    expect(candidatesWhileWaiting.map((c) => c.instance.id)).toContain(
      'inst-other',
    );

    instances.resumeFromWait('inst-wait');
    expect(instances.get('inst-wait')?.state.status).toBe('idle');

    instances.transitionState('inst-wait', {
      status: 'waiting',
      reason: 'login',
      detail: 'https://accounts.google.com/signin',
    });
    await flushAlerts();
    expect(sendCount).toBe(2);
  });
});