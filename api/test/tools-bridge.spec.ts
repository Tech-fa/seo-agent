import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AgentsService } from '../src/core/agents/agents.service';
import { AgentSessionService } from '../src/core/agent-session/agent-session.service';
import { InstanceStreamService } from '../src/core/agent-session/instance-stream.service';
import { TranscriptService } from '../src/core/agent-session/transcript.service';
import { createConnectionsStub } from '../src/core/connections/test-connections-stub';
import { InstancesService } from '../src/core/instances/instances.service';
import { EventsService } from '../src/core/store/events.service';
import { SqliteStore } from '../src/core/store/sqlite-store';
import { StoreModule } from '../src/core/store/store.module';
import { ChangesService } from '../src/core/changes/changes.service';
import { PassContextStore } from '../src/core/tools/pass-context.store';
import { StoreService } from '../src/core/store/store.service';
import { ToolsController } from '../src/core/tools/tools.controller';
import { createGitServiceForTests } from './git-service-factory';
import { GitSettingsWatch } from '../src/core/git/git-settings-watch';
import { ToolsService } from '../src/core/tools/tools.service';
import { stubViewsService } from './stub-views-service';
import { WorkspacesService } from '../src/core/workspaces/workspaces.service';
import { createBrowserServiceStub } from './fixtures/browser-service-stub';
import {
  createApprovalsServiceStub,
  createMailServiceStub,
} from './fixtures/mail-services-stub';
import { testPack } from './packs/test-pack';

const fakeAgentPath = join(__dirname, 'fake-acp-agent.mjs');

@Module({
  imports: [StoreModule],
  controllers: [ToolsController],
  providers: [ToolsService, EventsService, AgentsService, InstancesService],
})
class ToolsHttpApp {}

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

function writeFakeScript(dir: string): string {
  const scriptPath = join(dir, 'fake-acp.json');
  writeFileSync(
    scriptPath,
    JSON.stringify({
      prompts: [{ updates: [], stopReason: 'end_turn' }],
      expectMcpServerName: 'agent-platform',
    }),
  );
  return scriptPath;
}

describe('tools MCP bridge (AC-1)', () => {
  it('session/new lists the bridge; probe lists and calls store.read and test-pack.echo', async () => {
    const temp = mkdtempSync(join(tmpdir(), 'tools-bridge-'));
    const repo = join(temp, 'repo');
    mkdirSync(repo);
    initGitRepo(repo);

    const previousPort = process.env.PORT;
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

    const stream = new InstanceStreamService();
    const sessions = new AgentSessionService(
      transcript,
      stream,
      events,
      instances,
      workspaces,
      tools,
      new GitSettingsWatch(events),
    );

    const scriptPath = writeFakeScript(temp);
    sessions.setSpawnOverrideForTests((cwd) => ({
      command: process.execPath,
      args: [fakeAgentPath],
      cwd,
      env: { ...process.env, FAKE_ACP_SCRIPT: scriptPath },
    }));

    const httpRef = await Test.createTestingModule({
      imports: [ToolsHttpApp],
    })
      .overrideProvider(ToolsService)
      .useValue(tools)
      .overrideProvider(AgentsService)
      .useValue(agents)
      .overrideProvider(InstancesService)
      .useValue(instances)
      .compile();

    const httpApp = httpRef.createNestApplication();
    httpApp.setGlobalPrefix('api');
    await httpApp.init();
    await httpApp.listen(0, '127.0.0.1');
    const address = httpApp.getHttpServer().address();
    const port =
      typeof address === 'object' && address ? address.port : 3100;
    process.env.PORT = String(port);

    const workspace = workspaces.create({ path: repo });
    const instance = instances.create({
      workspaceId: workspace.id,
      kindId: 'test-pack',
    });

    tools.beginPass(instance.id, 'bridge-run-1', ['store.read', 'test-pack.echo']);

    await sessions.prompt(instance.id, 'bridge-prep', 'ping');
    const manager = sessions.getSessionManagerForTests(instance.id);
    const servers = manager?.resolveMcpServers() ?? [];
    const mcpConfig = servers.find((s) => s.name === 'agent-platform');
    expect(mcpConfig).toBeDefined();

    const base = `http://127.0.0.1:${port}/api`;
    const bridgeEnv = mcpConfig?.env ?? {};
    const token = bridgeEnv.AGENT_PLATFORM_TOOL_TOKEN;
    expect(bridgeEnv.AGENT_PLATFORM_API_BASE).toBe(`${base}`);

    const listRes = await fetch(`${base}/tools/mcp/list`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(listRes.ok).toBe(true);
    const listed = (await listRes.json()) as { tools: { name: string }[] };
    expect(listed.tools.map((t) => t.name)).toEqual(
      expect.arrayContaining(['store.read', 'test-pack.echo']),
    );

    const echoRes = await fetch(`${base}/tools/mcp/call`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'test-pack.echo',
        arguments: { message: 'bridge' },
      }),
    });
    const echoBody = (await echoRes.json()) as {
      content: { text: string }[];
    };
    expect(echoBody.content[0]?.text).toContain('bridge');

    const readRes = await fetch(`${base}/tools/mcp/call`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'store.read',
        arguments: { collection: 'test_pack_items' },
      }),
    });
    const readBody = (await readRes.json()) as {
      content: { text: string }[];
    };
    expect(readBody.content[0]?.text).toContain('documents');

    await httpApp.close();
    sessions.onModuleDestroy();
    sqlite.close();
    rmSync(temp, { recursive: true, force: true });
    if (previousPort === undefined) {
      delete process.env.PORT;
    } else {
      process.env.PORT = previousPort;
    }
  });
});