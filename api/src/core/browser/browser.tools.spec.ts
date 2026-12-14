import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentsService } from '../agents/agents.service';
import { BrowserService } from './browser.service';
import { createConnectionsStub } from '../connections/test-connections-stub';
import { InstancesService } from '../instances/instances.service';
import { EventsService } from '../store/events.service';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import { ChangesService } from '../changes/changes.service';
import { PassContextStore } from '../tools/pass-context.store';
import { ToolsService } from '../tools/tools.service';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { testPack } from '../../../test/packs/test-pack';
import { packA } from '../../../test/packs/namespacing-packs';
import { FakeBrowserDriver } from '../../../test/fixtures/fake-browser-driver';
import {
  createApprovalsServiceStub,
  createMailServiceStub,
} from '../../../test/fixtures/mail-services-stub';
import { stubViewsService } from '../../../test/stub-views-service';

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

function toolText(result: { content: { text: string }[]; isError?: boolean }) {
  return result.content[0]?.text ?? '';
}

function buildToolsHarness(temp: string) {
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
  agents.registerPackForTests(packA);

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

  const browser = new BrowserService();
  const fake = new FakeBrowserDriver();
  browser.setDriverForTests(fake);

  const gitStub = { propose: jest.fn() };
  const tools = new ToolsService(
    store,
    events,
    agents,
    instances,
    stubViewsService(),
    new PassContextStore(),
    new ChangesService(),
    gitStub as never,
    browser,
    createMailServiceStub(),
    createApprovalsServiceStub(),
  );
  tools.onModuleInit();

  const workspace = workspaces.create({ path: repo });

  return { tools, instances, workspace, fake };
}

describe('browser tools (AC-3, AC-4)', () => {
  it('stops on login wall and refuses blocked URLs', async () => {
    const temp = mkdtempSync(join(tmpdir(), 'browser-tools-'));
    const { tools, instances, workspace, fake } = buildToolsHarness(temp);

    const blockedInstance = instances.create({
      workspaceId: workspace.id,
      kindId: 'test-pack',
    });
    const otherInstance = instances.create({
      workspaceId: workspace.id,
      kindId: 'a',
    });

    const blockedToken = tools.getSessionToken(blockedInstance.id);
    const otherToken = tools.getSessionToken(otherInstance.id);

    tools.beginPass(blockedInstance.id, 'run-wall', ['browser.open']);
    fake.setFixture(
      workspace.id,
      'google-sign-in.html',
      'https://accounts.google.com/v3/signin/identifier',
    );

    const wall = await tools.callToolForToken(blockedToken, {
      name: 'browser.open',
      arguments: {
        url: 'https://accounts.google.com/v3/signin/identifier',
      },
    });
    expect(JSON.parse(toolText(wall))).toEqual({
      status: 'login_required',
      url: 'https://accounts.google.com/v3/signin/identifier',
    });

    const waiting = instances.get(blockedInstance.id);
    expect(waiting?.state).toEqual({
      status: 'waiting',
      reason: 'login',
      detail: 'https://accounts.google.com/v3/signin/identifier',
    });

    tools.beginPass(blockedInstance.id, 'run-type', [
      'browser.open',
      'browser.type',
    ]);
    fake.setFixture(workspace.id, 'normal.html', 'https://example.com/home');
    fake.setField(workspace.id, '#pass', {
      type: 'password',
      name: 'pass',
      id: 'pass',
    });
    await tools.callToolForToken(blockedToken, {
      name: 'browser.open',
      arguments: { url: 'https://example.com/home' },
    });

    const typeResult = await tools.callToolForToken(blockedToken, {
      name: 'browser.type',
      arguments: { selector: '#pass', text: 'secret' },
    });
    expect(typeResult.isError).toBe(true);
    expect(toolText(typeResult)).toMatch(/password|one-time-code/i);

    tools.beginPass(blockedInstance.id, 'run-block', ['browser.open']);
    const blocked = await tools.callToolForToken(blockedToken, {
      name: 'browser.open',
      arguments: { url: 'https://blocked.example/secret' },
    });
    expect(blocked.isError).toBe(true);
    expect(toolText(blocked)).toMatch(/blocked/i);

    tools.beginPass(otherInstance.id, 'run-ok', ['browser.open']);
    fake.setFixture(workspace.id, 'normal.html', 'https://blocked.example/secret');
    const ok = await tools.callToolForToken(otherToken, {
      name: 'browser.open',
      arguments: { url: 'https://blocked.example/secret' },
    });
    expect(ok.isError).toBeFalsy();
    expect(JSON.parse(toolText(ok))).toMatchObject({ ok: true });

    rmSync(temp, { recursive: true, force: true });
  });
});