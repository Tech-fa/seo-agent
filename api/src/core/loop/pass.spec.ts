import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentsService } from '../agents/agents.service';
import type { IAgentSessionService } from '../agent-session/agent-session.service.interface';
import { ChangesService } from '../changes/changes.service';
import { InstancesService } from '../instances/instances.service';
import type { InstanceRecord } from '../instances/instance.types';
import { EventsService } from '../store/events.service';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import { PassContextStore } from '../tools/pass-context.store';
import { ToolsService } from '../tools/tools.service';
import { stubViewsService } from '../../../test/stub-views-service';
import { RUNS_COLLECTION } from '../tools/builtin-tools';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { WriteLock } from '../workspaces/write-lock';
import { createBrowserServiceStub } from '../../../test/fixtures/browser-service-stub';
import {
  createApprovalsServiceStub,
  createMailServiceStub,
} from '../../../test/fixtures/mail-services-stub';
import { testPack } from '../../../test/packs/test-pack';
import { createConnectionsStub } from '../connections/test-connections-stub';
import { namespaceTaskId } from '../agents/namespacing';
import { documentToTask } from '../tasks/task.mapper';
import { TASKS_COLLECTION } from '../tasks/task.types';
import { upsertSeedTasks } from '../agents/seed-sync';
import { createGitServiceForTests } from '../../../test/git-service-factory';
import { PassRunner } from './pass-runner';
import type { EligibilityDeps } from './eligibility';
import { knownToolNamesForKind } from '../tasks/task.tools';
import {
  DEFAULT_PASS_INTERVAL_MINUTES,
  readPlatformLoopConfig,
} from './loop-settings';
import { recoverInterruptedPasses } from './loop-recovery';
import type { InstanceLoopMeta } from './loop.types';

function initGitRepo(dir: string): void {
  execFileSync('git', ['init'], { cwd: dir });
  execFileSync('git', ['config', 'user.email', 't@example.com'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 'T'], { cwd: dir });
  writeFileSync(join(dir, 'README.md'), 'hi');
  execFileSync('git', ['add', 'README.md'], { cwd: dir });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: dir });
  execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/x/y.git'], {
    cwd: dir,
  });
}

function createHarness() {
  const temp = mkdtempSync(join(tmpdir(), 'loop-pass-'));
  const repo = join(temp, 'repo');
  mkdirSync(repo);
  initGitRepo(repo);

  const sqlite = new SqliteStore(join(temp, 'store.sqlite'));
  const store = new StoreService();
  store.attachForTests(sqlite);
  const events = new EventsService();
  events.attachForTests(sqlite);

  const agents = new AgentsService(store);
  agents.registerPackForTests(testPack);
  upsertSeedTasks(store, 'test-pack', agents.getSeedTasks('test-pack'));

  const okConnections = createConnectionsStub({
    missingConnections: () => [],
  });

  const partialInstances = {
    moduleId: 'instances' as const,
    pauseInstancesForWorkspace: jest.fn(),
    resumeInstancesForWorkspace: jest.fn(),
    archiveInstancesForWorkspace: jest.fn(),
  };

  const workspaces = new WorkspacesService(
    store,
    events,
    partialInstances as never,
  );
  workspaces.onModuleInit();

  const instances = new InstancesService(
    store,
    events,
    workspaces,
    agents,
    okConnections,
  );

  const passContext = new PassContextStore();
  const git = createGitServiceForTests(agents, events, store);
  const tools = new ToolsService(
    store,
    events,
    agents,
    instances,
    stubViewsService(),
    passContext,
    new ChangesService(),
    git,
    createBrowserServiceStub(),
    createMailServiceStub(),
    createApprovalsServiceStub(),
  );
  tools.onModuleInit();

  const workspace = workspaces.create({ path: repo });
  const instance = instances.create({
    workspaceId: workspace.id,
    kindId: 'test-pack',
  });

  const loopMeta = new Map<string, InstanceLoopMeta>([
    [
      instance.id,
      {
        passIntervalMinutes: DEFAULT_PASS_INTERVAL_MINUTES,
        pendingDiscovery: false,
      },
    ],
  ]);

  const changes = new ChangesService();
  let nowMs = Date.now();

  function buildRunner(
    session: IAgentSessionService,
    platformOverride?: Partial<{ passTimeoutMinutes: number }>,
  ): PassRunner {
    const writeLock = new WriteLock(store);
    const eligibilityDepsFor = (inst: InstanceRecord): EligibilityDeps => ({
      store,
      instanceId: inst.id,
      workspaceId: inst.workspaceId,
      knownTools: knownToolNamesForKind(agents, inst.kindId),
      budgetLimit: (budgetKey) => {
        const def = agents
          .getBudgets(inst.kindId)
          .find((b) => b.namespacedKey === budgetKey);
        return def ? { period: def.period, limit: def.default } : null;
      },
      budgetLeft: (key, period, limit) =>
        instances.budgetLeft(inst.id, key, period, limit),
      isTargetLocked: (task) =>
        changes.isTargetLockedForTask(inst.workspaceId, task),
      packRules: agents.getEligibilityRules(inst.kindId).map((rule) => ({
        id: rule.namespacedId,
        description: rule.description,
        check: rule.check,
      })),
      now: new Date(nowMs),
    });

    return new PassRunner({
      store,
      instances,
      sessions: session,
      tools,
      passContext,
      platformConfig: {
        ...readPlatformLoopConfig(store),
        ...platformOverride,
      },
      nowMs: () => nowMs,
      rolePromptFor: (kindId) =>
        agents.getRegistered(kindId)?.manifest.rolePrompt ?? '',
      discoveryTaskId: (kindId) => agents.getDiscoveryTaskSlug(kindId),
      listTasksForKind: (kindId) =>
        store
          .find(TASKS_COLLECTION, {
            filters: [{ path: 'kind', op: 'eq', value: kindId }],
          })
          .map((doc) => documentToTask(doc)),
      getLoopMeta: (id) => {
        const doc = store.get('instances', id);
        const fromDoc = doc?.loop as InstanceLoopMeta | undefined;
        return (
          fromDoc ??
          loopMeta.get(id) ?? {
            passIntervalMinutes: DEFAULT_PASS_INTERVAL_MINUTES,
          }
        );
      },
      setLoopMeta: (id, meta) => {
        loopMeta.set(id, meta);
        store.patch('instances', id, { loop: meta });
      },
      eligibilityDepsFor,
      summaryProvidersFor: () => [],
      writeLock: {
        acquire: (workspaceId, runId) =>
          writeLock.acquire(workspaceId, runId, nowMs).acquired,
        release: (workspaceId, runId) => writeLock.release(workspaceId, runId),
      },
    });
  }

  return {
    store,
    instances,
    tools,
    passContext,
    instance,
    buildRunner,
    setNow: (ms: number) => {
      nowMs = ms;
    },
    cleanup: () => rmSync(temp, { recursive: true, force: true }),
  };
}

describe('pass (AC-4, AC-5, AC-6)', () => {
  it('fails invalid_choice after one retry and restricts tools after valid choice', async () => {
    const h = createHarness();
    const session: IAgentSessionService = {
      moduleId: 'agent-session',
      scheduleInstanceSession: jest.fn(),
      closeInstanceSession: jest.fn(),
      cancelPrompt: jest.fn().mockResolvedValue(undefined),
      isPromptInProgress: jest.fn(),
      getActiveRunId: jest.fn(),
      registerPromptSettledListener: jest.fn(),
      recheckSessionsAfterWake: jest.fn(),
      prompt: jest.fn(async (_id, runId, text) => {
        const token = h.tools.getSessionToken(h.instance.id);
        if (text.includes('Choose exactly one')) {
          await h.tools.callToolForToken(token, {
            name: 'task.choose',
            arguments: { taskId: 'test-pack.nope', reason: 'bad' },
          });
          await h.tools.callToolForToken(token, {
            name: 'task.choose',
            arguments: { taskId: 'test-pack.nope', reason: 'bad again' },
          });
        } else {
          await h.tools.callToolForToken(token, {
            name: 'run.report',
            arguments: { outcome: 'done', summary: 'ok' },
          });
        }
        return { stopReason: 'end_turn', updates: [] };
      }),
    };

    const invalidRunner = h.buildRunner(session);
    const invalid = await invalidRunner.runPass(h.instance);
    const invalidRun = h.store.get(RUNS_COLLECTION, invalid.runId);
    expect(invalid.outcome).toBe('failed');
    expect(invalidRun?.failureReason).toBe('invalid_choice');

    const goodSession: IAgentSessionService = {
      ...session,
      prompt: jest.fn(async (_id, _runId, text) => {
        const token = h.tools.getSessionToken(h.instance.id);
        if (text.includes('Choose exactly one')) {
          await h.tools.callToolForToken(token, {
            name: 'task.choose',
            arguments: {
              taskId: 'test-pack.sample_task',
              reason: 'data says so',
            },
          });
        } else {
          await expect(
            h.tools.callToolForToken(token, {
              name: 'test-pack.write',
              arguments: { text: 'nope' },
            }),
          ).resolves.toMatchObject({ isError: true });
          await h.tools.callToolForToken(token, {
            name: 'test-pack.echo',
            arguments: { message: 'hi' },
          });
          await h.tools.callToolForToken(token, {
            name: 'run.report',
            arguments: { outcome: 'done', summary: 'finished' },
          });
        }
        return { stopReason: 'end_turn', updates: [] };
      }),
    };

    const runner = h.buildRunner(goodSession);
    const result = await runner.runPass(h.instance);
    const run = h.store.get(RUNS_COLLECTION, result.runId);
    expect(run?.taskId).toBe('test-pack.sample_task');
    expect(run?.reason).toBe('data says so');
    expect(run?.outcome).toBe('done');

    h.cleanup();
  });

  it('records timeout and interrupted failures (AC-5)', async () => {
    const h = createHarness();

    let releasePrompt: (() => void) | null = null;
    const hanging: IAgentSessionService = {
      moduleId: 'agent-session',
      scheduleInstanceSession: jest.fn(),
      closeInstanceSession: jest.fn(),
      cancelPrompt: jest.fn(async () => {
        releasePrompt?.();
      }),
      isPromptInProgress: jest.fn(),
      getActiveRunId: jest.fn(),
      registerPromptSettledListener: jest.fn(),
      recheckSessionsAfterWake: jest.fn(),
      prompt: jest.fn(
        () =>
          new Promise((resolve) => {
            releasePrompt = () =>
              resolve({ stopReason: 'cancelled', updates: [] });
          }),
      ),
    };

    const timeoutRunner = h.buildRunner(hanging, { passTimeoutMinutes: 0.001 });
    const timeoutPromise = timeoutRunner.runPass(h.instance);
    await new Promise((resolve) => setTimeout(resolve, 120));
    const timeoutResult = await timeoutPromise;
    expect(timeoutResult.outcome).toBe('failed');
    const timeoutRun = h.store.get(RUNS_COLLECTION, timeoutResult.runId);
    expect(timeoutRun?.failureReason).toBe('timeout');

    const runId = 'run-interrupted';
    h.store.put(RUNS_COLLECTION, {
      id: runId,
      workspaceId: h.instance.workspaceId,
      instanceId: h.instance.id,
      startedAt: new Date().toISOString(),
      taskId: 'test-pack.sample_task',
    });
    h.instances.transitionState(h.instance.id, {
      status: 'running',
      taskId: 'test-pack.sample_task',
    });

    recoverInterruptedPasses(h.store, h.instances);
    const interrupted = h.store.get(RUNS_COLLECTION, runId);
    expect(interrupted?.failureReason).toBe('interrupted');
    expect(h.instances.get(h.instance.id)?.state.status).toBe('idle');

    h.cleanup();
  });

  it('runs discovery without choice and no_op without prompt (AC-6)', async () => {
    const h = createHarness();
    const discoveryKind = 'test-pack';
    const discoveryId = namespaceTaskId(discoveryKind, 'sample_task');

    h.store.patch('instances', h.instance.id, {
      loop: {
        passIntervalMinutes: 30,
        pendingDiscovery: true,
      },
    });

    let prompts = 0;
    const session: IAgentSessionService = {
      moduleId: 'agent-session',
      scheduleInstanceSession: jest.fn(),
      closeInstanceSession: jest.fn(),
      cancelPrompt: jest.fn().mockResolvedValue(undefined),
      isPromptInProgress: jest.fn(),
      getActiveRunId: jest.fn(),
      registerPromptSettledListener: jest.fn(),
      recheckSessionsAfterWake: jest.fn(),
      prompt: jest.fn(async (_id, _runId, text) => {
        prompts += 1;
        expect(text).toContain(discoveryId);
        const token = h.tools.getSessionToken(h.instance.id);
        await h.tools.callToolForToken(token, {
          name: 'run.report',
          arguments: { outcome: 'done', summary: 'discovered' },
        });
        return { stopReason: 'end_turn', updates: [] };
      }),
    };

    const discoveryRunner = h.buildRunner(session);
    const discovery = await discoveryRunner.runPass(h.instance);
    expect(discovery.outcome).toBe('done');
    expect(prompts).toBe(1);

    for (const doc of h.store.find(TASKS_COLLECTION)) {
      h.store.patch(TASKS_COLLECTION, doc.id, { enabled: false });
    }

    prompts = 0;
    const noOp = await discoveryRunner.runPass(h.instance);
    expect(noOp.outcome).toBe('no_op');
    expect(prompts).toBe(0);

    h.cleanup();
  });
});