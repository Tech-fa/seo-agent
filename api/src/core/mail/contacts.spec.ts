import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineAgentPack } from '../sdk/define-agent-pack';
import { AgentsService } from '../agents/agents.service';
import { SqliteStore } from '../store/sqlite-store';
import { EventsService } from '../store/events.service';
import { StoreService } from '../store/store.service';
import { createConnectionsStub } from '../connections/test-connections-stub';
import { CONTACTS_COLLECTION } from './contact.types';
import { ContactsService } from './contacts.service';
import { MailPolicyError } from './mail.errors';
import { MailService } from './mail.service';
import {
  DEFAULT_MAIL_OPT_OUT_LINE,
  patchPlatformMailSettings,
} from './platform-mail-settings';

describe('contact ledger (AC-4)', () => {
  it('refuses duplicate domain first contact, missing opt-out, and do-not-contact domain', () => {
    const dir = mkdtempSync(join(tmpdir(), 'contacts-'));
    const sqlite = new SqliteStore(join(dir, 'store.sqlite'));
    const store = new StoreService();
    store.attachForTests(sqlite);
    const agents = new AgentsService(store);
    agents.registerPackForTests(
      defineAgentPack({
        manifest: {
          id: 'kind-a',
          name: 'A',
          version: '1',
          description: 'x',
          rolePrompt: 'x',
          requires: {},
        },
        contactLedgerRule: {
          firstContactPerDomain: true,
          followUps: 1,
          followUpAfterDays: 7,
        },
      }),
    );
    patchPlatformMailSettings(store, {
      mailSenderName: 'Pat Example',
      mailOptOutLine: DEFAULT_MAIL_OPT_OUT_LINE,
    });

    const contacts = new ContactsService(store, agents);
    const threeDaysAgo = new Date(
      Date.now() - 3 * 24 * 60 * 60 * 1000,
    ).toISOString();
    store.put(CONTACTS_COLLECTION, {
      instanceId: 'instance-a',
      email: 'first@example.org',
      domain: 'example.org',
      kind: 'first',
      sentAt: threeDaysAgo,
    });
    store.put(CONTACTS_COLLECTION, {
      domain: 'blocked.org',
      doNotContact: true,
      email: 'block@blocked.org',
      instanceId: 'manual',
      kind: 'first',
      sentAt: threeDaysAgo,
    });

    const optOutBody = `Hello there.\n\n${DEFAULT_MAIL_OPT_OUT_LINE}`;

    expect(() =>
      contacts.validateOutboundDraft({
        kindId: 'kind-a',
        to: 'other@example.org',
        body: optOutBody,
        kind: 'first',
      }),
    ).toThrow(MailPolicyError);

    expect(() =>
      contacts.validateOutboundDraft({
        kindId: 'kind-a',
        to: 'new@example.com',
        body: 'Hello without opt-out',
        kind: 'first',
      }),
    ).toThrow(MailPolicyError);

    expect(() =>
      contacts.validateOutboundDraft({
        kindId: 'kind-a',
        to: 'hello@blocked.org',
        body: optOutBody,
        kind: 'first',
      }),
    ).toThrow(MailPolicyError);
  });

  it('counts an email sent without an approval as a contact when Gmail gives no clear answer', async () => {
    const store = new StoreService();
    store.attachForTests(new SqliteStore(':memory:'));
    const events = new EventsService();
    events.attachForTests(store.getBackendForTests());
    const contacts = new ContactsService(store, new AgentsService(store));
    const mail = new MailService(createConnectionsStub(), store, events, contacts);
    const sendRaw = jest.fn().mockRejectedValue({ status: 503 });
    mail.setGmailClientForTests({ sendRaw, getProfileEmail: async () => 'me@example.com' });
    patchPlatformMailSettings(store, { mailSenderName: 'Pat Example' });
    const send = () =>
      mail.sendOutboundDraft({
        workspaceId: 'ws-1',
        instanceId: 'inst-1',
        kindId: 'kind-a',
        draft: {
          to: 'a@example.org',
          subject: 'Hello',
          body: DEFAULT_MAIL_OPT_OUT_LINE,
          contactKind: 'first',
        },
      });

    await expect(send()).rejects.toThrow('may have been sent');
    await expect(send()).rejects.toThrow('Already sent a first contact');

    expect(sendRaw).toHaveBeenCalledTimes(1);
  });
});
