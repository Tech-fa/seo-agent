import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentsService } from '../agents/agents.service';
import { ApprovalsService } from './approvals.service';
import { EventsService } from '../store/events.service';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import { createGitServiceForTests } from '../../../test/git-service-factory';
import { createMailServiceStub } from '../../../test/fixtures/mail-services-stub';
import { MailService } from '../mail/mail.service';
import { buildSummaryProviders } from '../loop/summary-providers';
import { ChangesService } from '../changes/changes.service';
import type { InstanceRecord } from '../instances/instance.types';

describe('approvals summary provider (AC-3)', () => {
  it('includes rejection notes in the next prompt', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'apr-sum-'));
    const sqlite = new SqliteStore(join(dir, 'store.sqlite'));
    const store = new StoreService();
    store.attachForTests(sqlite);
    const events = new EventsService();
    events.attachForTests(sqlite);
    const agents = new AgentsService(store);
    const git = createGitServiceForTests(agents, events, store);
    const mail = createMailServiceStub() as unknown as MailService;
    const approvals = new ApprovalsService(store, events, agents, mail, git);

    store.put('instances', {
      id: 'inst-a',
      workspaceId: 'ws',
      kindId: 'k',
      settings: {},
      state: { status: 'idle' },
      profile: {},
      budgetCounters: {},
    });

    const row = approvals.request({
      workspaceId: 'ws',
      instanceId: 'inst-a',
      kindId: 'k',
      actionType: 'mail.send',
      summary: 'email',
      draft: { to: 'a@b.com', subject: 's', body: 'b', contactKind: 'first' },
    });
    await approvals.reject(row.id, 'Please shorten the body');

    const instance: InstanceRecord = {
      id: 'inst-a',
      workspaceId: 'ws',
      kindId: 'k',
      settings: {},
      state: { status: 'idle' },
      profile: {},
      budgetCounters: {},
      createdAt: '',
      updatedAt: '',
    };

    const providers = buildSummaryProviders(instance, {
      store,
      instances: { list: () => [instance] } as never,
      agents,
      changes: new ChangesService(),
      peekQueuedMessages: () => [],
      summarizeApprovalFeedback: (id) => approvals.summarizeFeedbackForPrompt(id),
    });

    const approvalsProvider = providers.find((p) => p.id === 'platform.approvals');
    const text = await approvalsProvider!.summarize();
    expect(text).toContain('Please shorten the body');
  });
});