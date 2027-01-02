import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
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
import { ChangesService } from '../changes/changes.service';
import { PassContextStore } from '../tools/pass-context.store';
import { ToolsService } from '../tools/tools.service';
import { stubViewsService } from '../../../test/stub-views-service';
import { createBrowserServiceStub } from '../../../test/fixtures/browser-service-stub';
import {
  createApprovalsServiceStub,
  createMailServiceStub,
} from '../../../test/fixtures/mail-services-stub';
import { testPack } from '../../../test/packs/test-pack';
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

function createHarness(scriptPrompts: unknown[]) {
  const temp = mkdtempSync(join(tmpdir(), 'stream-spec-'));
  const repo = join(temp, 'repo');
  mkdirSync(repo);
  initGitRepo(repo);

  const sqlite = new SqliteStore(join(temp, 'store.sqlite'));
  const store = new StoreService();
  store.attachForTests(sqlite);
  const events = new EventsService();
  events.attachForTests(sqlite);
  const stream = new InstanceStreamService();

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

  const transcript = new TranscriptService(store);

  const instancesWithoutSessions = new InstancesService(
    store,
    events,
    workspaces,
    agents,
    okConnections,
  );

  const tools = new ToolsService(
    store,
    events,
    agents,
    instancesWithoutSessions,
    stubViewsService(),
    new PassContextStore(),
    new ChangesService(),
    createGitServiceForTests(agents, events, store),
    createBrowserServiceStub(),
    createMailServiceStub(),
    createApprovalsServiceStub(),
  );
  tools.onModuleInit();

  const scriptPath = writeFakeScript(temp, scriptPrompts);

  const sessions = new AgentSessionService(
    transcript,
    stream,
    events,
    instancesWithoutSessions,
    workspaces,
    tools,
    new GitSettingsWatch(events),
  );
  sessions.setSpawnOverrideForTests((cwd) => ({
    command: process.execPath,
    args: [fakeAgentPath],
    cwd,
    env: { ...process.env, FAKE_ACP_SCRIPT: scriptPath },
  }));

  const instances = new InstancesService(
    store,
    events,
    workspaces,
    agents,
    okConnections,
    sessions,
  );

  const workspace = workspaces.create({ path: repo });
  const instance = instances.create({
    workspaceId: workspace.id,
    kindId: 'test-pack',
  });

  return {
    temp,
    sqlite,
    stream,
    sessions,
    instance,
    cleanup: () => {
      sessions.onModuleDestroy();
      sqlite.close();
      rmSync(temp, { recursive: true, force: true });
    },
  };
}

describe('StreamController (AC-1)', () => {
  it('streams session updates in order and resumes after Last-Event-ID without duplicates', async () => {
    const harness = createHarness([
      {
        updates: [
          {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: 'live' },
          },
          {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: ' stream' },
          },
        ],
        stopReason: 'end_turn',
      },
    ]);

    try {
      const liveIds: string[] = [];
      const unsub = harness.stream.subscribe(
        harness.instance.id,
        undefined,
        (event) => {
          if (event.data.type === 'session_update') {
            liveIds.push(event.id);
          }
        },
      );

      await harness.sessions.prompt(harness.instance.id, 'run-stream', 'go');
      unsub();

      expect(liveIds).toHaveLength(2);
      expect(Number(liveIds[1])).toBeGreaterThan(Number(liveIds[0]));

      const replayIds: string[] = [];
      const unsubReplay = harness.stream.subscribe(
        harness.instance.id,
        liveIds[1],
        (event) => {
          if (event.data.type === 'session_update') {
            replayIds.push(event.id);
          }
        },
      );

      expect(replayIds).toEqual([]);
      unsubReplay();
    } finally {
      harness.cleanup();
    }
  });
});