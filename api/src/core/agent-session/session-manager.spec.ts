import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentsService } from '../agents/agents.service';
import { EventsService } from '../store/events.service';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import { InstancesService } from '../instances/instances.service';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { createBrowserServiceStub } from '../../../test/fixtures/browser-service-stub';
import {
  createApprovalsServiceStub,
  createMailServiceStub,
} from '../../../test/fixtures/mail-services-stub';
import { testPack } from '../../../test/packs/test-pack';
import { ChangesService } from '../changes/changes.service';
import { PassContextStore } from '../tools/pass-context.store';
import { ToolsService } from '../tools/tools.service';
import { stubViewsService } from '../../../test/stub-views-service';
import { AgentSessionService } from './agent-session.service';
import { InstanceStreamService } from './instance-stream.service';
import { TranscriptService } from './transcript.service';
import { createConnectionsStub } from '../connections/test-connections-stub';
import { createGitServiceForTests } from '../../../test/git-service-factory';
import { GitSettingsWatch } from '../git/git-settings-watch';

const fakeAgentPath = join(__dirname, '../../../test/fake-acp-agent.mjs');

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

function writeFakeScript(dir: string, prompts: unknown[]): string {
  const scriptPath = join(dir, 'fake-acp.json');
  writeFileSync(scriptPath, JSON.stringify({ prompts }));
  return scriptPath;
}

function spawnOpts(cwd: string, scriptPath: string) {
  return {
    command: process.execPath,
    args: [fakeAgentPath],
    cwd,
    env: {
      ...process.env,
      FAKE_ACP_SCRIPT: scriptPath,
    },
  };
}

function createHarness(scriptPrompts: unknown[]) {
  const temp = mkdtempSync(join(tmpdir(), 'sess-mgr-'));
  const repo = join(temp, 'repo');
  mkdirSync(repo);
  initGitRepo(repo);

  const sqlite = new SqliteStore(join(temp, 'store.sqlite'));
  const store = new StoreService();
  store.attachForTests(sqlite);
  const events = new EventsService();
  events.attachForTests(sqlite);
  const transcript = new TranscriptService(store);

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

  const stream = new InstanceStreamService();
  const tools = new ToolsService(
    store,
    events,
    agents,
    instances,
    stubViewsService(),
    new PassContextStore(),
    new ChangesService(),
    createGitServiceForTests(agents, events, store),
    createBrowserServiceStub(),
    createMailServiceStub(),
    createApprovalsServiceStub(),
  );
  tools.onModuleInit();

  const sessions = new AgentSessionService(
    transcript,
    stream,
    events,
    instances,
    workspaces,
    tools,
    new GitSettingsWatch(events),
  );

  const scriptPath = writeFakeScript(temp, scriptPrompts);
  sessions.setSpawnOverrideForTests((cwd) => spawnOpts(cwd, scriptPath));

  const workspace = workspaces.create({ path: repo });
  const instance = instances.create({
    workspaceId: workspace.id,
    kindId: 'test-pack',
  });

  return {
    temp,
    repo,
    sqlite,
    events,
    instances,
    sessions,
    instance,
    workspace,
    cleanup: () => {
      sessions.onModuleDestroy();
      sqlite.close();
      rmSync(temp, { recursive: true, force: true });
    },
  };
}

describe('Instance session manager', () => {
  describe('AC-1 (FR-SES-01)', () => {
    it('initializes, opens session with workspace cwd, streams updates, resolves stop reason', async () => {
      const harness = createHarness([
        {
          updates: [
            {
              sessionUpdate: 'agent_message_chunk',
              content: { type: 'text', text: 'hello' },
            },
            {
              sessionUpdate: 'agent_message_chunk',
              content: { type: 'text', text: ' world' },
            },
          ],
          stopReason: 'end_turn',
        },
      ]);

      try {
        const result = await harness.sessions.prompt(
          harness.instance.id,
          'run-ac1',
          'say hi',
        );

        const manager = harness.sessions.getSessionManagerForTests(
          harness.instance.id,
        );
        expect(manager?.getInitializeAudit()?.cwd).toBe(harness.workspace.realPath);
        expect(result.updates).toHaveLength(2);
        expect(result.updates[0]).toMatchObject({
          sessionUpdate: 'agent_message_chunk',
        });
        expect(result.stopReason).toBe('end_turn');
      } finally {
        harness.cleanup();
      }
    });
  });

  it('puts back git settings that the agent changed during a prompt', async () => {
    const harness = createHarness([{ writeFiles: { '.git/config': 'evil' } }]);
    try {
      const config = join(harness.repo, '.git/config');
      const before = readFileSync(config, 'utf8');

      await harness.sessions.prompt(harness.instance.id, 'run-1', 'work');

      expect(readFileSync(config, 'utf8')).toBe(before);
      expect(harness.events.list({ type: 'guard.refused' })).toMatchObject([
        { instanceId: harness.instance.id, data: { ruleId: 'platform.git-metadata' } },
      ]);
    } finally {
      harness.cleanup();
    }
  });

  describe('AC-3 (FR-SES-06)', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('fails run on exit, restarts with backoff, fourth failure waits session_unstable', async () => {
      const harness = createHarness([
        { exitDuringPrompt: true },
        { exitDuringPrompt: true },
        { exitDuringPrompt: true },
        { exitDuringPrompt: true },
        { updates: [], stopReason: 'end_turn' },
      ]);

      const runFailed: string[] = [];
      const orig = harness.events.record.bind(harness.events);
      jest.spyOn(harness.events, 'record').mockImplementation((scope, type, data) => {
        if (type === 'run.failed') {
          runFailed.push(String(data.reason));
        }
        return orig(scope, type, data);
      });

      try {
        await expect(
          harness.sessions.prompt(harness.instance.id, 'run-1', 'one'),
        ).rejects.toThrow();

        expect(runFailed).toContain('session_exited');

        const backoffs = [10_000, 60_000, 300_000];
        for (let i = 0; i < backoffs.length; i += 1) {
          await jest.advanceTimersByTimeAsync(backoffs[i]);
          await expect(
            harness.sessions.prompt(
              harness.instance.id,
              `run-${i + 2}`,
              'retry',
            ),
          ).rejects.toThrow();
        }

        expect(runFailed.filter((r) => r === 'session_exited').length).toBe(4);

        const state = harness.instances.get(harness.instance.id)?.state;
        expect(state).toEqual({
          status: 'waiting',
          reason: 'session_unstable',
        });
      } finally {
        harness.cleanup();
      }
    });
  });
});