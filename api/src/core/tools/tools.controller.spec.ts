import { UnauthorizedException } from '@nestjs/common';
import { AgentsService } from '../agents/agents.service';
import { InstancesService } from '../instances/instances.service';
import { EventsService } from '../store/events.service';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import { RUNS_COLLECTION } from './builtin-tools';
import { ToolsController } from './tools.controller';
import { ChangesService } from '../changes/changes.service';
import { PassContextStore } from './pass-context.store';
import { ToolsService } from './tools.service';
import { createConnectionsStub } from '../connections/test-connections-stub';
import { createGitServiceForTests } from '../../../test/git-service-factory';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { createBrowserServiceStub } from '../../../test/fixtures/browser-service-stub';
import {
  createApprovalsServiceStub,
  createMailServiceStub,
} from '../../../test/fixtures/mail-services-stub';
import { testPack } from '../../../test/packs/test-pack';
import { stubViewsService } from '../../../test/stub-views-service';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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

describe('ToolsController (AC-4)', () => {
  it('records redacted tool calls and rejects invalid tokens with 401', async () => {
    const temp = mkdtempSync(join(tmpdir(), 'tools-ctrl-'));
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

    const controller = new ToolsController(tools);

    const workspace = workspaces.create({ path: repo });
    const instance = instances.create({
      workspaceId: workspace.id,
      kindId: 'test-pack',
    });

    const runId = 'run-ctrl-1';
    tools.beginPass(instance.id, runId, ['test-pack.echo']);

    const token = tools.getSessionToken(instance.id);
    expect(token.length).toBeGreaterThan(10);

    expect(() => controller.list(undefined)).toThrow(UnauthorizedException);

    const list = controller.list(`Bearer ${token}`);
    expect(list.tools.some((t) => t.name === 'test-pack.echo')).toBe(true);

    const callResult = await controller.call(`Bearer ${token}`, {
      name: 'test-pack.echo',
      arguments: {
        message: 'hello',
        token: 'abc',
        url: 'https://u:p@host/x',
      },
    });
    expect(callResult.isError).not.toBe(true);

    const run = store.get(RUNS_COLLECTION, runId) as {
      toolCalls?: { arguments: Record<string, unknown>; resultSummary: string }[];
    };
    const recorded = run.toolCalls?.[0];
    expect(recorded?.arguments.token).toBe('***');
    expect(JSON.stringify(recorded?.arguments)).not.toContain('u:p');
    expect(recorded?.resultSummary.length ?? 0).toBeLessThanOrEqual(2000);
    expect(JSON.stringify(run)).not.toContain('abc');

    sqlite.close();
    rmSync(temp, { recursive: true, force: true });
  });
});