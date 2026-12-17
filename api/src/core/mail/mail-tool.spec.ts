import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentsService } from '../agents/agents.service';
import { ApprovalsService } from '../approvals/approvals.service';
import { EventsService } from '../store/events.service';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import { ConnectionsService } from '../connections/connections.service';
import { ContactsService } from './contacts.service';
import type { IGmailClient } from './gmail-client';
import { createMailTools } from './mail-tools';
import { MailService } from './mail.service';
import { DEFAULT_MAIL_OPT_OUT_LINE, patchPlatformMailSettings } from './platform-mail-settings';
import { APPROVALS_COLLECTION } from '../approvals/approval.types';
import { PassContextStore } from '../tools/pass-context.store';
import { buildToolContext } from '../tools/tool-context';
import { createGitServiceForTests } from '../../../test/git-service-factory';

describe('mail.send tool (AC-3)', () => {
  it('creates a pending approval then sends and stores the message id when approved', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mail-tool-'));
    const sqlite = new SqliteStore(join(dir, 'store.sqlite'));
    const store = new StoreService();
    store.attachForTests(sqlite);
    const events = new EventsService();
    events.attachForTests(sqlite);
    const agents = new AgentsService(store);
    const connections = new ConnectionsService(store, agents, {
      transitionState: () => {
        throw new Error('unused');
      },
    } as never);
    connections.configureForTests({ appHome: join(dir, 'app-home') });
    mkdirSync(join(dir, 'app-home'), { recursive: true });

    const contacts = new ContactsService(store, agents);
    const mail = new MailService(connections, store, events, contacts);
    let sent = 0;
    const gmail: IGmailClient = {
      sendRaw: async () => {
        sent += 1;
        return { id: 'gmail-msg-42' };
      },
      getProfileEmail: async () => 'me@example.com',
    };
    mail.setGmailClientForTests(gmail);
    const git = createGitServiceForTests(agents, events, store);
    const approvals = new ApprovalsService(store, events, agents, mail, git);
    const passContext = new PassContextStore();

    patchPlatformMailSettings(store, {
      mailSenderName: 'Pat Example',
      mailOptOutLine: DEFAULT_MAIL_OPT_OUT_LINE,
    });

    store.put('workspaces', {
      id: 'ws-1',
      name: 'Ws',
      path: dir,
      realPath: dir,
      state: 'active',
    });
    store.put('instances', {
      id: 'inst-1',
      workspaceId: 'ws-1',
      kindId: 'kind-a',
      settings: {},
      state: { status: 'running', taskId: 't1' },
      profile: {},
      budgetCounters: {},
    });

    const tool = createMailTools({ mail, approvals, passContext }).find(
      (row) => row.name === 'mail.send',
    )!;
    const ctx = buildToolContext({
      store,
      events,
      instance: {
        id: 'inst-1',
        workspaceId: 'ws-1',
        kindId: 'kind-a',
        settings: {},
        state: { status: 'running', taskId: 't1' },
        profile: {},
        budgetCounters: {},
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      run: {
        id: 'run-1',
        workspaceId: 'ws-1',
        instanceId: 'inst-1',
        taskId: 't1',
        toolCalls: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    });
    const body = `Hi\n\n${DEFAULT_MAIL_OPT_OUT_LINE}`;
    const pending = await tool.handler(ctx, {
      to: 'friend@example.com',
      subject: 'Hello',
      body,
      contactKind: 'first',
    });
    expect(pending).toEqual({
      status: 'pending_approval',
      approvalId: expect.any(String),
    });
    expect(sent).toBe(0);

    const approvalId = String((pending as { approvalId: string }).approvalId);
    const approved = await approvals.approve(approvalId);
    expect(approved.status).toBe('approved');
    const [executed] = await approvals.executeApprovedForInstance('inst-1');
    expect(executed?.status).toBe('executed');
    expect(executed.messageId).toBe('gmail-msg-42');
    expect(sent).toBe(1);

    const stored = store.get(APPROVALS_COLLECTION, approvalId);
    expect(stored?.messageId).toBe('gmail-msg-42');
  });
});