import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BrowserService } from '../src/core/browser/browser.service';
import { AgentsService } from '../src/core/agents/agents.service';
import { InstancesService } from '../src/core/instances/instances.service';
import { EventsService } from '../src/core/store/events.service';
import { SqliteStore } from '../src/core/store/sqlite-store';
import { StoreService } from '../src/core/store/store.service';
import { WorkspacesService } from '../src/core/workspaces/workspaces.service';
import { createConnectionsStub } from '../src/core/connections/test-connections-stub';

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

/**
 * Needs visible Chrome on a laptop. Skipped in CI and unless RUN_BROWSER_INT_TESTS=1.
 */
const describeChrome =
  process.env.CI || process.env.RUN_BROWSER_INT_TESTS !== '1'
    ? describe.skip
    : describe;

describeChrome('browser integration (AC-1)', () => {
  it('uses separate profiles and persists cookies across restart', async () => {
    const temp = mkdtempSync(join(tmpdir(), 'browser-int-'));
    const previousAppHome = process.env.APP_HOME;
    process.env.APP_HOME = join(temp, 'app-home');
    mkdirSync(process.env.APP_HOME, { recursive: true });

    const repoA = join(temp, 'repo-a');
    const repoB = join(temp, 'repo-b');
    mkdirSync(repoA);
    mkdirSync(repoB);
    initGitRepo(repoA);
    initGitRepo(repoB);

    const sqlite = new SqliteStore(join(temp, 'store.sqlite'));
    const store = new StoreService();
    store.attachForTests(sqlite);
    const events = new EventsService();
    events.attachForTests(sqlite);
    const agents = new AgentsService(store);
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
      createConnectionsStub({ missingConnections: () => [] }),
    );

    const browser = new BrowserService();
    const wsA = workspaces.create({ path: repoA });
    const wsB = workspaces.create({ path: repoB });

    const pageUrl = 'about:blank';
    const cookieUrl = 'https://cookie-persistence.example/';

    const profileA = browser.chromeProfileDir(wsA.id);
    const profileB = browser.chromeProfileDir(wsB.id);

    await browser.open(wsA.id, pageUrl, 'i-a');
    await browser.open(wsB.id, pageUrl, 'i-b');

    expect(profileA).not.toBe(profileB);
    expect(existsSync(profileA)).toBe(true);
    expect(existsSync(profileB)).toBe(true);

    await browser.integrationSetCookie(wsA.id, {
      name: 'persist_me',
      value: 'still_here',
      url: cookieUrl,
    });
    await browser.integrationCloseWorkspace(wsA.id);

    const browser2 = new BrowserService();
    const value = await browser2.integrationGetCookie(
      wsA.id,
      'persist_me',
      cookieUrl,
    );
    expect(value).toBe('still_here');

    await browser2.integrationShutdown();
    process.env.APP_HOME = previousAppHome;
    rmSync(temp, { recursive: true, force: true });
  }, 120_000);
});