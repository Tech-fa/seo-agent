import { AgentsService } from '../../../core/agents/agents.service';
import { ApprovalsService } from '../../../core/approvals/approvals.service';
import { ChangesService } from '../../../core/changes/changes.service';
import { createConnectionsStub } from '../../../core/connections/test-connections-stub';
import { InstancesService } from '../../../core/instances/instances.service';
import { CONTACTS_COLLECTION } from '../../../core/mail/contact.types';
import { ContactsService } from '../../../core/mail/contacts.service';
import { MailService } from '../../../core/mail/mail.service';
import { patchPlatformMailSettings } from '../../../core/mail/platform-mail-settings';
import { EventsService } from '../../../core/store/events.service';
import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import { PassContextStore } from '../../../core/tools/pass-context.store';
import { ToolsService } from '../../../core/tools/tools.service';
import { createGitServiceForTests } from '../../../../test/git-service-factory';
import { stubViewsService } from '../../../../test/stub-views-service';
import seoPack from '../index';

const INSTANCE = 'inst-seo';
const OPT_OUT = 'Write "stop" and I will not write again.';
const DAY_MS = 24 * 60 * 60 * 1000;

/** The real services, so a tool gets the scoped store it has in the app. Only Gmail and Chrome are fakes. */
function createHarness() {
  const sqlite = new SqliteStore(':memory:');
  const store = new StoreService();
  store.attachForTests(sqlite);
  const events = new EventsService();
  events.attachForTests(sqlite);
  const agents = new AgentsService(store);
  agents.registerPackForTests(seoPack);
  const connections = createConnectionsStub();
  const mail = new MailService(
    connections,
    store,
    events,
    new ContactsService(store, agents),
  );
  const sendRaw = jest.fn(async () => ({ id: 'gmail-1' }));
  mail.setGmailClientForTests({
    sendRaw,
    getProfileEmail: async () => 'me@example.com',
  });
  const browser = {
    open: jest.fn(async () => ({})),
    type: jest.fn(async () => undefined),
    click: jest.fn(async () => undefined),
    waitFor: jest.fn(async () => undefined),
  };
  const git = createGitServiceForTests(agents, events, store);
  const approvals = new ApprovalsService(
    store,
    events,
    agents,
    mail,
    git,
    undefined,
    browser as never,
  );
  const passContext = new PassContextStore();
  const tools = new ToolsService(
    store,
    events,
    agents,
    new InstancesService(store, events, {} as never, agents, connections),
    stubViewsService(),
    passContext,
    new ChangesService(),
    git,
    browser as never,
    mail,
    approvals,
  );
  tools.onModuleInit();

  patchPlatformMailSettings(store, {
    mailSenderName: 'Pat Example',
    mailOptOutLine: OPT_OUT,
  });
  store.put('instances', {
    id: INSTANCE,
    workspaceId: 'ws-1',
    kindId: 'seo',
    settings: {},
    state: { status: 'running', taskId: 'seo.draft_outreach' },
    profile: {},
    budgetCounters: {},
  });
  void passContext.beginChoice(INSTANCE, 'run-1', []);
  tools.beginPass(INSTANCE, 'run-1', [
    'seo.outreach_draft',
    'seo.directory_submit_draft',
  ]);

  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await tools.callToolForToken(tools.getSessionToken(INSTANCE), {
      name,
      arguments: args,
    });
    return result.content[0]!.text;
  };
  const approveAndRun = async () => {
    await approvals.approve(approvals.listPending()[0]!.id);
    return approvals.executeApprovedForInstance(INSTANCE);
  };
  return { store, approvals, passContext, sendRaw, browser, call, approveAndRun };
}

const email = {
  to: 'editor@partner.example',
  subject: 'Quick note',
  body: `Hi,\n\nCould you add a link?\n\n${OPT_OUT}`,
  contactKind: 'first',
};

const directory = {
  directoryUrl: 'https://directory.example/submit',
  directoryId: 'dir-1',
  summary: 'Submit to Example Directory',
  submitSelector: '#send',
  fields: [{ selector: '#name', value: 'Example', kind: 'text' }],
};

describe('outreach drafts (AC-3)', () => {
  let app: ReturnType<typeof createHarness>;

  beforeEach(() => {
    app = createHarness();
  });

  it('waits for approval and sends nothing', async () => {
    const answer = JSON.parse(await app.call('seo.outreach_draft', email)) as unknown;

    const pending = app.approvals.listPending();
    expect(pending).toEqual([
      expect.objectContaining({
        workspaceId: 'ws-1',
        instanceId: INSTANCE,
        kindId: 'seo',
        actionType: 'seo.outreach',
        summary: 'Outreach to editor@partner.example (first)',
        draft: email,
        status: 'pending',
      }),
    ]);
    expect(answer).toEqual({ status: 'pending_approval', approvalId: pending[0]!.id });
    expect(app.sendRaw).not.toHaveBeenCalled();
  });

  it('uses the summary of the agent when there is one', async () => {
    await app.call('seo.outreach_draft', { ...email, summary: 'Ask for a link' });

    expect(app.approvals.listPending()[0]).toMatchObject({ summary: 'Ask for a link' });
  });

  it('ends the pass as waiting for approval', async () => {
    await app.call('seo.outreach_draft', email);

    expect(app.passContext.consumeNeedsApproval(INSTANCE)).toBe(true);
  });

  it('sends the email once approved and records the contact', async () => {
    await app.call('seo.outreach_draft', email);

    const executed = await app.approveAndRun();

    expect(executed).toEqual([
      expect.objectContaining({ status: 'executed', messageId: 'gmail-1' }),
    ]);
    expect(app.sendRaw).toHaveBeenCalledTimes(1);
    expect(app.store.find(CONTACTS_COLLECTION, {})).toEqual([
      expect.objectContaining({ email: 'editor@partner.example', kind: 'first' }),
    ]);
  });

  it('names the required opt-out line when the email lacks it', async () => {
    const answer = await app.call('seo.outreach_draft', { ...email, body: 'Hi' });

    expect(answer).toContain(OPT_OUT);
    expect(app.approvals.listPending()).toEqual([]);
  });

  it('refuses a draft while the sender has no name', async () => {
    patchPlatformMailSettings(app.store, { mailSenderName: '' });

    const answer = await app.call('seo.outreach_draft', email);

    expect(answer).toContain('Configure your real name in Settings');
    expect(app.approvals.listPending()).toEqual([]);
  });

  it('refuses a second first contact in the same domain', async () => {
    await app.call('seo.outreach_draft', email);
    await app.approveAndRun();

    const answer = await app.call('seo.outreach_draft', {
      ...email,
      to: 'other@partner.example',
    });

    expect(answer).toBe('Already sent a first contact to someone at partner.example');
    expect(app.approvals.listPending()).toEqual([]);
  });

  it('fails an approved email that is no longer allowed and goes on', async () => {
    await app.call('seo.outreach_draft', email);
    await app.call('seo.outreach_draft', { ...email, to: 'other@partner.example' });
    await app.call('seo.directory_submit_draft', directory);
    const [first, second, third] = app.approvals.listPending();
    await app.approvals.approve(first!.id);
    await app.approvals.approve(second!.id);
    await app.approvals.approve(third!.id);

    const executed = await app.approvals.executeApprovedForInstance(INSTANCE);

    expect(executed).toEqual([
      expect.objectContaining({ status: 'executed' }),
      expect.objectContaining({
        status: 'failed',
        executionDetail: 'Already sent a first contact to someone at partner.example',
      }),
      expect.objectContaining({ status: 'executed' }),
    ]);
    expect(app.sendRaw).toHaveBeenCalledTimes(1);
  });

  it('fails an approved email whose address was edited into an invalid one', async () => {
    await app.call('seo.outreach_draft', email);
    await app.approvals.approve(app.approvals.listPending()[0]!.id, { to: 'editor' });

    const executed = await app.approvals.executeApprovedForInstance(INSTANCE);

    expect(executed).toEqual([
      expect.objectContaining({
        status: 'failed',
        executionDetail: 'Invalid email address: editor',
      }),
    ]);
    expect(app.sendRaw).not.toHaveBeenCalled();
  });

  it('keeps an approved email for a later pass when Gmail cannot be reached', async () => {
    await app.call('seo.outreach_draft', email);
    app.sendRaw.mockRejectedValueOnce(new Error('network down'));

    await expect(app.approveAndRun()).rejects.toThrow('network down');

    const executed = await app.approvals.executeApprovedForInstance(INSTANCE);
    expect(executed[0]).toMatchObject({ status: 'executed' });
  });

  it('sends a follow-up eight days after the first contact', async () => {
    await app.call('seo.outreach_draft', email);
    await app.approveAndRun();
    const [contact] = app.store.find(CONTACTS_COLLECTION, {});
    app.store.patch(CONTACTS_COLLECTION, contact!.id, {
      sentAt: new Date(Date.now() - 8 * DAY_MS).toISOString(),
    });

    await app.call('seo.outreach_draft', { ...email, contactKind: 'follow_up' });
    const executed = await app.approveAndRun();

    expect(executed[0]).toMatchObject({ status: 'executed' });
    expect(app.sendRaw).toHaveBeenCalledTimes(2);
  });
});

describe('directory submission drafts', () => {
  let app: ReturnType<typeof createHarness>;

  beforeEach(() => {
    app = createHarness();
  });

  it('waits for approval and leaves the site alone', async () => {
    const answer = JSON.parse(
      await app.call('seo.directory_submit_draft', directory),
    ) as unknown;

    const pending = app.approvals.listPending();
    expect(pending).toEqual([
      expect.objectContaining({
        workspaceId: 'ws-1',
        instanceId: INSTANCE,
        kindId: 'seo',
        actionType: 'seo.directorySubmission',
        summary: 'Submit to Example Directory',
        draft: directory,
        status: 'pending',
      }),
    ]);
    expect(answer).toEqual({ status: 'pending_approval', approvalId: pending[0]!.id });
    expect(app.browser.open).not.toHaveBeenCalled();
  });

  it('fills in and sends the form once approved', async () => {
    await app.call('seo.directory_submit_draft', directory);

    const executed = await app.approveAndRun();

    expect(executed[0]).toMatchObject({ status: 'executed' });
    expect(app.browser.type).toHaveBeenCalledWith('ws-1', '#name', 'Example');
    expect(app.browser.click).toHaveBeenCalledWith('ws-1', '#send');
  });
});
