import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentsService } from '../agents/agents.service';
import { ApprovalsService } from './approvals.service';
import { EventsService } from '../store/events.service';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import { createBareOriginFixture } from '../../../test/fixtures/git/repo-harness';
import { createGitServiceForTests } from '../../../test/git-service-factory';
import { testPack } from '../../../test/packs/test-pack';
import { PassContextStore } from '../tools/pass-context.store';
import { PassRunner } from '../loop/pass-runner';
import type { IAgentSessionService } from '../agent-session/agent-session.service.interface';
import { REPO_CHANGE_ACTION_TYPE } from './platform-action-types';
import { APPROVALS_COLLECTION } from './approval.types';
import { namespaceActionTypeId } from '../agents/namespacing';
import { createMailServiceStub } from '../../../test/fixtures/mail-services-stub';
import { MailService } from '../mail/mail.service';

function initRepo(dir: string): void {
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir });
  execFileSync('git', ['config', 'user.email', 't@example.com'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 'T'], { cwd: dir });
  writeFileSync(join(dir, 'README.md'), 'base\n');
  execFileSync('git', ['add', 'README.md'], { cwd: dir });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: dir });
}

describe('approval executor (AC-2)', () => {
  jest.setTimeout(120_000);
  it('runs approved repo and pack actions before choice; guard refusal marks failed', async () => {
    const fx = createBareOriginFixture();
    const dir = mkdtempSync(join(tmpdir(), 'apr-exec-'));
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

    writeFileSync(join(fx.cloneDir, 'README.md'), 'good change\n');
    const propose = await git.propose({
      workspacePath: fx.cloneDir,
      publishBranch: 'main',
      buildCommand: 'true',
      originUrl: fx.originUrl,
      kindId: 'test-pack',
      taskId: 'test-pack.sample_task',
      instanceId: 'inst-1',
      workspaceId: 'ws-1',
      summary: 'readme',
      changeKind: 'noop-change',
      targets: ['README.md'],
      draftApprovalId: 'apr-repo',
    });
    expect(propose.ok).toBe(true);

    const diff = await git.diffBetweenRefs(
      fx.cloneDir,
      'main',
      propose.ok ? String(propose.draftBranch) : '',
    );

    store.put('instances', {
      id: 'inst-1',
      workspaceId: 'ws-1',
      kindId: 'test-pack',
      settings: {},
      state: { status: 'idle' },
      profile: {},
      budgetCounters: {},
    });

    approvals.request({
      id: 'apr-repo',
      workspaceId: 'ws-1',
      instanceId: 'inst-1',
      kindId: 'test-pack',
      actionType: REPO_CHANGE_ACTION_TYPE,
      summary: 'readme',
      draft: {
        workspacePath: fx.cloneDir,
        publishBranch: 'main',
        buildCommand: 'true',
        originUrl: fx.originUrl,
        kindId: 'test-pack',
        taskId: 'test-pack.sample_task',
        summary: 'readme',
        changeKind: 'noop-change',
        targets: ['README.md'],
        changeId: propose.ok ? propose.changeId : '',
        commitSha: propose.ok ? propose.commitSha : '',
        draftBranch: propose.ok ? propose.draftBranch : '',
        unifiedDiff: diff,
      },
    });
    await approvals.approve('apr-repo');

    const packAction = namespaceActionTypeId('test-pack', 'approval_action');
    approvals.request({
      workspaceId: 'ws-1',
      instanceId: 'inst-1',
      kindId: 'test-pack',
      actionType: packAction,
      summary: 'pack action',
      draft: { marker: 'ran' },
    });
    const packRow = store
      .find(APPROVALS_COLLECTION, {
        filters: [{ path: 'status', op: 'eq', value: 'pending' }],
      })
      .find((row) => row.actionType === packAction);
    await approvals.approve(String(packRow?.id));

    mkdirSync(join(fx.cloneDir, 'tmp'), { recursive: true });
    writeFileSync(join(fx.cloneDir, 'tmp', 'bad.txt'), 'x');
    const draftBranch = propose.ok ? String(propose.draftBranch) : '';
    execFileSync('git', ['checkout', draftBranch], { cwd: fx.cloneDir });
    execFileSync('git', ['add', 'tmp/bad.txt'], { cwd: fx.cloneDir });
    execFileSync('git', ['commit', '-m', 'add tmp'], { cwd: fx.cloneDir });
    execFileSync('git', ['checkout', 'main'], { cwd: fx.cloneDir });

    const executed = await approvals.executeApprovedForInstance('inst-1');
    expect(executed).toHaveLength(2);
    const repoResult = executed.find((row) => row.id === 'apr-repo');
    expect(repoResult?.status).toBe('failed');
    expect(repoResult?.failedGuardRuleId).toBe('test-pack.no-tmp');

    const packResult = executed.find((row) => row.actionType === packAction);
    expect(packResult?.status).toBe('executed');

    const passContext = new PassContextStore();
    let executedBeforeChoice = false;
    const session: IAgentSessionService = {
      moduleId: 'agent-session',
      scheduleInstanceSession: jest.fn(),
      closeInstanceSession: jest.fn(),
      cancelPrompt: jest.fn(),
      isPromptInProgress: jest.fn(),
      getActiveRunId: jest.fn(),
      registerPromptSettledListener: jest.fn(),
      recheckSessionsAfterWake: jest.fn(),
      prompt: jest.fn(async () => ({ stopReason: 'end_turn', updates: [] })),
    };

    const runner = new PassRunner({
      store,
      instances: {
        get: () => ({
          id: 'inst-1',
          workspaceId: 'ws-1',
          kindId: 'test-pack',
          settings: {},
          state: { status: 'idle' },
          profile: {},
          budgetCounters: {},
          createdAt: '',
          updatedAt: '',
        }),
        transitionState: jest.fn(),
      } as never,
      sessions: session,
      tools: { beginPass: jest.fn(), endTurn: jest.fn() } as never,
      passContext,
      executeApprovedApprovals: async () => {
        executedBeforeChoice = true;
      },
      platformConfig: {
        maxConcurrentPasses: 1,
        passTimeoutMinutes: 30,
      },
      nowMs: () => Date.now(),
      rolePromptFor: () => 'role',
      discoveryTaskId: () => undefined,
      listTasksForKind: () => [],
      getLoopMeta: () => ({ passIntervalMinutes: 30, pendingDiscovery: false }),
      setLoopMeta: jest.fn(),
      eligibilityDepsFor: () => ({}) as never,
      summaryProvidersFor: () => [],
      writeLock: {
        acquire: () => true,
        release: jest.fn(),
      },
    });

    store.put('workspaces', {
      id: 'ws-1',
      realPath: fx.cloneDir,
      publishBranch: 'main',
    });

    await runner.runPass({
      id: 'inst-1',
      workspaceId: 'ws-1',
      kindId: 'test-pack',
      settings: {},
      state: { status: 'idle' },
      profile: {},
      budgetCounters: {},
      createdAt: '',
      updatedAt: '',
    });
    expect(executedBeforeChoice).toBe(true);

    fx.dispose();
    rmSync(dir, { recursive: true, force: true });
  });
});