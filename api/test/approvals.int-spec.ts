jest.setTimeout(120_000);

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentsService } from '../src/core/agents/agents.service';
import { ApprovalsService } from '../src/core/approvals/approvals.service';
import { APPROVALS_COLLECTION } from '../src/core/approvals/approval.types';
import { REPO_CHANGE_ACTION_TYPE } from '../src/core/approvals/platform-action-types';
import { EventsService } from '../src/core/store/events.service';
import { SqliteStore } from '../src/core/store/sqlite-store';
import { StoreService } from '../src/core/store/store.service';
import { testPack } from './packs/test-pack';
import { createBareOriginFixture } from './fixtures/git/repo-harness';
import { createGitServiceForTests } from './git-service-factory';
import { createGitTools } from '../src/core/tools/git-tools';
import { PassContextStore } from '../src/core/tools/pass-context.store';
import { buildToolContext } from '../src/core/tools/tool-context';
import { createMailServiceStub } from './fixtures/mail-services-stub';
import { MailService } from '../src/core/mail/mail.service';

describe('approvals integration (AC-1)', () => {
  it('approve mode keeps publish branch unchanged with draft; auto mode pushes', async () => {
    const fx = createBareOriginFixture();
    const dir = mkdtempSync(join(tmpdir(), 'apr-int-'));
    const sqlite = new SqliteStore(join(dir, 'store.sqlite'));
    const store = new StoreService();
    store.attachForTests(sqlite);
    const events = new EventsService();
    events.attachForTests(sqlite);
    const agents = new AgentsService(store);
    agents.registerPackForTests(testPack);
    const git = createGitServiceForTests(agents, events, store);
    const mail = createMailServiceStub() as unknown as MailService;
    const approvals = new ApprovalsService(store, events, agents, mail, git);
    const passContext = new PassContextStore();

    store.put('instances', {
      id: 'inst-approve',
      workspaceId: 'ws',
      kindId: 'test-pack',
      settings: { approvalModes: { [REPO_CHANGE_ACTION_TYPE]: 'approve' } },
      state: { status: 'running', taskId: 't' },
      profile: {},
      budgetCounters: {},
    });
    store.put('instances', {
      id: 'inst-auto',
      workspaceId: 'ws',
      kindId: 'test-pack',
      settings: { approvalModes: { [REPO_CHANGE_ACTION_TYPE]: 'auto' } },
      state: { status: 'running', taskId: 't' },
      profile: {},
      budgetCounters: {},
    });

    const tool = createGitTools({ git, passContext, approvals }).find(
      (row) => row.name === 'git.propose',
    )!;

    const ctxApprove = buildToolContext({
      store,
      events,
      instance: store.get('instances', 'inst-approve') as never,
      run: {
        id: 'run-1',
        workspaceId: 'ws',
        instanceId: 'inst-approve',
        taskId: 't',
        toolCalls: [],
        createdAt: '',
        updatedAt: '',
      },
    });
    passContext.beginChoice('inst-approve', 'run-1', []);
    passContext.markTaskPhase('inst-approve');
    const approvePass = passContext.get('inst-approve')!;
    approvePass.workspacePath = fx.cloneDir;
    approvePass.publishBranch = 'main';
    approvePass.buildCommand = 'true';
    approvePass.originUrl = fx.originUrl;
    approvePass.taskId = 'test-pack.sample_task';

    const remoteBefore = execFileSync(
      'git',
      ['--git-dir', fx.bareOrigin, 'rev-parse', 'main'],
      { encoding: 'utf8' },
    ).trim();

    writeFileSync(join(fx.cloneDir, 'README.md'), 'approve mode\n');
    const pending = await tool.handler(ctxApprove, {
      summary: 'approve draft',
      kind: 'noop-change',
      targets: ['README.md'],
    });
    expect(pending).toMatchObject({ status: 'pending_approval' });

    const approvalId = String((pending as { approvalId: string }).approvalId);
    const stored = store.get(APPROVALS_COLLECTION, approvalId);
    expect(stored?.status).toBe('pending');
    expect((stored?.draft as { unifiedDiff?: string }).unifiedDiff).toContain(
      'approve mode',
    );

    const branches = execFileSync('git', ['branch', '--list', 'agent/draft-*'], {
      cwd: fx.cloneDir,
      encoding: 'utf8',
    });
    expect(branches).toContain(`agent/draft-${approvalId}`);

    const remoteAfterPending = execFileSync(
      'git',
      ['--git-dir', fx.bareOrigin, 'rev-parse', 'main'],
      { encoding: 'utf8' },
    ).trim();
    expect(remoteAfterPending).toBe(remoteBefore);

    const clone2 = mkdtempSync(join(tmpdir(), 'apr-auto-'));
    execFileSync('git', ['clone', fx.originUrl, clone2]);
    execFileSync('git', ['checkout', 'main'], { cwd: clone2 });
    execFileSync('git', ['config', 'user.email', 't@example.com'], { cwd: clone2 });
    execFileSync('git', ['config', 'user.name', 'T'], { cwd: clone2 });

    const ctxAuto = buildToolContext({
      store,
      events,
      instance: store.get('instances', 'inst-auto') as never,
      run: {
        id: 'run-2',
        workspaceId: 'ws',
        instanceId: 'inst-auto',
        taskId: 't',
        toolCalls: [],
        createdAt: '',
        updatedAt: '',
      },
    });
    passContext.beginChoice('inst-auto', 'run-2', []);
    passContext.markTaskPhase('inst-auto');
    const autoPass = passContext.get('inst-auto')!;
    autoPass.workspacePath = clone2;
    autoPass.publishBranch = 'main';
    autoPass.buildCommand = 'true';
    autoPass.originUrl = fx.originUrl;
    autoPass.taskId = 'test-pack.sample_task';

    writeFileSync(join(clone2, 'README.md'), 'auto push\n');
    const auto = await tool.handler(ctxAuto, {
      summary: 'auto change',
      kind: 'noop-change',
      targets: ['README.md'],
    });
    expect(auto).toMatchObject({ ok: true, pushed: true });

    const remoteLog = execFileSync(
      'git',
      ['--git-dir', fx.bareOrigin, 'log', '-1', '--format=%s'],
      { encoding: 'utf8' },
    );
    expect(remoteLog).toContain('auto change');

    fx.dispose();
    rmSync(dir, { recursive: true, force: true });
    rmSync(clone2, { recursive: true, force: true });
  });
});