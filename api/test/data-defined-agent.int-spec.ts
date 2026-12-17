import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentsService } from '../src/core/agents/agents.service';
import type { IAgentSessionService } from '../src/core/agent-session/agent-session.service.interface';
import { ChangesService } from '../src/core/changes/changes.service';
import { createGitServiceForTests } from './git-service-factory';
import { InstancesService } from '../src/core/instances/instances.service';
import type { InstanceRecord } from '../src/core/instances/instance.types';
import { documentToTask } from '../src/core/tasks/task.mapper';
import { TASKS_COLLECTION } from '../src/core/tasks/task.types';
import { EventsService } from '../src/core/store/events.service';
import { SqliteStore } from '../src/core/store/sqlite-store';
import { StoreService } from '../src/core/store/store.service';
import { PassContextStore } from '../src/core/tools/pass-context.store';
import { RUNS_COLLECTION } from '../src/core/tools/builtin-tools';
import { ToolsService } from '../src/core/tools/tools.service';
import { WorkspacesService } from '../src/core/workspaces/workspaces.service';
import { WriteLock } from '../src/core/workspaces/write-lock';
import { createBrowserServiceStub } from './fixtures/browser-service-stub';
import { stubViewsService } from './stub-views-service';
import {
  createApprovalsServiceStub,
  createMailServiceStub,
} from './fixtures/mail-services-stub';
import { testPack } from './packs/test-pack';
import { createConnectionsStub } from '../src/core/connections/test-connections-stub';
import type { EligibilityDeps } from '../src/core/loop/eligibility';
import { knownToolNamesForKind } from '../src/core/tasks/task.tools';
import {
  DEFAULT_PASS_INTERVAL_MINUTES,
  readPlatformLoopConfig,
} from '../src/core/loop/loop-settings';
import { PassRunner } from '../src/core/loop/pass-runner';
import type { InstanceLoopMeta } from '../src/core/loop/loop.types';
import docsKeeperBundle from '../../docs/agents/examples/docs-keeper.json';
import type { DataDefinedExportBundle } from '../src/core/agents/data-defined.types';

function setupGitFixture(): { temp: string; repo: string; bare: string } {
  const temp = mkdtempSync(join(tmpdir(), 'docs-keeper-'));
  const bare = join(temp, 'origin.git');
  mkdirSync(bare);
  execFileSync('git', ['init', '--bare'], { cwd: bare });

  const repo = join(temp, 'repo');
  mkdirSync(repo);
  execFileSync('git', ['init'], { cwd: repo });
  execFileSync('git', ['config', 'user.email', 't@example.com'], { cwd: repo });
  execFileSync('git', ['config', 'user.name', 'T'], { cwd: repo });
  writeFileSync(join(repo, 'README.md'), 'old readme\n');
  writeFileSync(
    join(repo, 'package.json'),
    JSON.stringify({ scripts: { test: 'echo ok' } }),
  );
  execFileSync('git', ['add', '.'], { cwd: repo });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: repo });
  execFileSync('git', ['branch', '-M', 'main'], { cwd: repo });
  execFileSync('git', ['remote', 'add', 'origin', bare], { cwd: repo });
  execFileSync('git', ['push', '-u', 'origin', 'main'], { cwd: repo });

  return { temp, repo, bare };
}

function latestCommitMessage(bare: string): string {
  return execFileSync(
    'git',
    ['--git-dir', bare, 'log', '-1', '--format=%B'],
  ).toString();
}

describe('data-defined agent integration (AC-2)', () => {
  it('runs docs-keeper pass, guard, and pushes Agent-Change trailer', async () => {
    const { temp, repo, bare } = setupGitFixture();
    const sqlite = new SqliteStore(join(temp, 'store.sqlite'));
    const store = new StoreService();
    store.attachForTests(sqlite);
    const events = new EventsService();
    events.attachForTests(sqlite);

    const agents = new AgentsService(store);
    agents.registerPackForTests(testPack);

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

    agents.importDataDefined(docsKeeperBundle as DataDefinedExportBundle);
    tools.reloadPackTools();

    const workspace = workspaces.create({ path: repo });
    store.patch('workspaces', workspace.id, {
      publishBranch: 'main',
      buildCommand: 'npm test',
    });

    const instance = instances.create({
      workspaceId: workspace.id,
      kindId: 'docs-keeper',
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

    function buildRunner(session: IAgentSessionService): PassRunner {
      const writeLock = new WriteLock(store);
      const eligibilityDepsFor = (inst: InstanceRecord): EligibilityDeps => ({
        store,
        instanceId: inst.id,
        workspaceId: inst.workspaceId,
        knownTools: knownToolNamesForKind(agents, inst.kindId),
        budgetLimit: () => null,
        budgetLeft: () => 1,
        isTargetLocked: (task) =>
          changes.isTargetLockedForTask(inst.workspaceId, task),
        packRules: [],
        now: new Date(nowMs),
      });

      return new PassRunner({
        store,
        instances,
        sessions: session,
        tools,
        passContext,
        platformConfig: readPlatformLoopConfig(store),
        nowMs: () => nowMs,
        rolePromptFor: (kindId) =>
          agents.getRegistered(kindId)?.manifest.rolePrompt ?? '',
        discoveryTaskId: () => undefined,
        listTasksForKind: (kindId) =>
          store
            .find(TASKS_COLLECTION, {
              filters: [{ path: 'kind', op: 'eq', value: kindId }],
            })
            .map((doc) => documentToTask(doc)),
        getLoopMeta: (id) =>
          loopMeta.get(id) ?? {
            passIntervalMinutes: DEFAULT_PASS_INTERVAL_MINUTES,
          },
        setLoopMeta: (id, meta) => {
          loopMeta.set(id, meta);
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
        const token = tools.getSessionToken(instance.id);
        if (text.includes('Choose exactly one')) {
          await tools.callToolForToken(token, {
            name: 'task.choose',
            arguments: {
              taskId: 'docs-keeper.sync_readme',
              reason: 'readme drift',
            },
          });
        } else {
          writeFileSync(
            join(repo, 'README.md'),
            '# Fixture\n\nScripts: test\n',
          );
          await tools.callToolForToken(token, {
            name: 'git.propose',
            arguments: {
              summary: 'sync readme',
              kind: 'change',
              targets: ['README.md'],
            },
          });
          await tools.callToolForToken(token, {
            name: 'run.report',
            arguments: { outcome: 'done', summary: 'readme updated' },
          });
        }
        return { stopReason: 'end_turn', updates: [] };
      }),
    };

    const runner = buildRunner(session);
    const result = await runner.runPass(instance);
    const run = store.get(RUNS_COLLECTION, result.runId);

    expect(result.outcome).toBe('done');
    expect(run?.taskId).toBe('docs-keeper.sync_readme');

    const message = latestCommitMessage(bare);
    expect(message).toContain('Agent-Change:');

    rmSync(temp, { recursive: true, force: true });
  });
});