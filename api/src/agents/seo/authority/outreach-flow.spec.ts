import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentsService } from '../../../core/agents/agents.service';
import { namespaceActionTypeId } from '../../../core/agents/namespacing';
import { ApprovalsService } from '../../../core/approvals/approvals.service';
import { APPROVALS_COLLECTION } from '../../../core/approvals/approval.types';
import { ConnectionsService } from '../../../core/connections/connections.service';
import { ContactsService } from '../../../core/mail/contacts.service';
import type { IGmailClient } from '../../../core/mail/gmail-client';
import { MailService } from '../../../core/mail/mail.service';
import { MailPolicyError } from '../../../core/mail/mail.errors';
import {
  DEFAULT_MAIL_OPT_OUT_LINE,
  patchPlatformMailSettings,
} from '../../../core/mail/platform-mail-settings';
import { CONTACTS_COLLECTION } from '../../../core/mail/contact.types';
import { EventsService } from '../../../core/store/events.service';
import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import { createGitServiceForTests } from '../../../../test/git-service-factory';
import seoPack from '../index';
import { requestSeoOutreachApproval } from './outreach-draft';
import { authorityTools } from './tools';
import type { PackToolContext } from '../../../core/sdk';

describe('outreach flow (AC-3)', () => {
  it('queues seo.outreach approval with sender and opt-out, sends to ledger, and enforces domain rules', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'outreach-flow-'));
    const sqlite = new SqliteStore(join(dir, 'store.sqlite'));
    const store = new StoreService();
    store.attachForTests(sqlite);
    const events = new EventsService();
    events.attachForTests(sqlite);
    const agents = new AgentsService(store);
    agents.registerPackForTests(seoPack);
    const connections = new ConnectionsService(store, agents, {
      transitionState: () => {
        throw new Error('unused');
      },
    } as never);
    connections.configureForTests({ appHome: join(dir, 'app-home') });
    mkdirSync(join(dir, 'app-home'), { recursive: true });

    patchPlatformMailSettings(store, {
      mailSenderName: 'Pat Example',
      mailOptOutLine: DEFAULT_MAIL_OPT_OUT_LINE,
    });

    const contacts = new ContactsService(store, agents);
    const mail = new MailService(connections, store, events, contacts);
    let sent = 0;
    const gmail: IGmailClient = {
      sendRaw: async () => {
        sent += 1;
        return { id: 'gmail-outreach-1' };
      },
      getProfileEmail: async () => 'me@example.com',
    };
    mail.setGmailClientForTests(gmail);
    const git = createGitServiceForTests(agents, events, store);
    const approvals = new ApprovalsService(store, events, agents, mail, git);

    store.put('workspaces', {
      id: 'ws-1',
      name: 'Ws',
      path: dir,
      realPath: dir,
      state: 'active',
    });
    store.put('instances', {
      id: 'inst-seo',
      workspaceId: 'ws-1',
      kindId: 'seo',
      settings: {},
      state: { status: 'running', taskId: 'seo.draft-outreach' },
      profile: {},
      budgetCounters: {},
    });

    const outreachAction = namespaceActionTypeId('seo', 'outreach');
    const body = `Hi,\n\nCould you add a link?\n\n${DEFAULT_MAIL_OPT_OUT_LINE}`;
    const tool = authorityTools.find((row) => row.name === 'outreach.draft')!;
    const ctx: PackToolContext = {
      store,
      events,
      workspaceId: 'ws-1',
      instanceId: 'inst-seo',
    };
    const pending = await tool.handler(ctx, {
      to: 'editor@partner.example',
      subject: 'Quick note',
      body,
      contactKind: 'first',
    });
    expect(pending).toEqual({
      status: 'pending_approval',
      approvalId: expect.any(String),
    });
    expect(sent).toBe(0);

    const approvalId = String((pending as { approvalId: string }).approvalId);
    const row = store.get(APPROVALS_COLLECTION, approvalId);
    expect(row?.actionType).toBe(outreachAction);
    expect(row?.status).toBe('pending');

    await approvals.approve(approvalId);
    const [executed] = await approvals.executeApprovedForInstance('inst-seo');
    expect(executed?.status).toBe('executed');
    expect(executed?.messageId).toBe('gmail-outreach-1');
    expect(sent).toBe(1);

    const ledger = store.find(CONTACTS_COLLECTION, {
      filters: [{ path: 'email', op: 'eq', value: 'editor@partner.example' }],
    });
    expect(ledger).toHaveLength(1);
    expect(ledger[0]?.kind).toBe('first');

    expect(() =>
      contacts.validateOutboundDraft({
        kindId: 'seo',
        to: 'other@partner.example',
        body,
        kind: 'first',
      }),
    ).toThrow(MailPolicyError);

    const eightDaysAgo = new Date(
      Date.now() - 8 * 24 * 60 * 60 * 1000,
    ).toISOString();
    const firstContact = ledger[0]!;
    store.patch(CONTACTS_COLLECTION, String(firstContact.id), {
      sentAt: eightDaysAgo,
    });

    const followBody = `Just checking in.\n\n${DEFAULT_MAIL_OPT_OUT_LINE}`;
    const follow = await requestSeoOutreachApproval({
      store,
      events,
      workspaceId: 'ws-1',
      instanceId: 'inst-seo',
      kindId: 'seo',
      namespacedOutreachAction: outreachAction,
      draft: {
        to: 'editor@partner.example',
        subject: 'Following up',
        body: followBody,
        contactKind: 'follow_up',
      },
    });
    await approvals.approve(follow.approvalId);
    const afterFollow = await approvals.executeApprovedForInstance('inst-seo');
    expect(afterFollow[0]?.status).toBe('executed');
    expect(sent).toBe(2);
  });
});