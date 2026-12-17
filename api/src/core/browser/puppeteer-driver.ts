import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { connect } from 'puppeteer-real-browser';
import type { Browser, Page } from 'rebrowser-puppeteer-core';
import { detectLoginWall } from './login-wall';
import type {
  BrowserDriver,
  BrowserNavigateResult,
  BrowserPageSnapshot,
} from './browser.types';

const IDLE_CLOSE_MS = 10 * 60 * 1000;

interface WorkspaceSession {
  browser: Browser;
  page: Page;
  chromePid?: number;
  idleTimer: ReturnType<typeof setTimeout> | null;
}

async function snapshotPage(page: Page): Promise<BrowserPageSnapshot> {
  return page.evaluate(() => {
    const links = [...document.querySelectorAll('a[href]')].map((a) => ({
      href: (a as HTMLAnchorElement).href,
      text: (a.textContent ?? '').trim().slice(0, 200),
    }));
    const forms = [...document.querySelectorAll('form')].map((form) => {
      const fields = [...form.querySelectorAll('input, select, textarea')].map(
        (el) => {
          const input = el as HTMLInputElement;
          const id = input.id;
          let label = '';
          if (id) {
            const labelEl = document.querySelector(`label[for="${id}"]`);
            label = (labelEl?.textContent ?? '').trim();
          }
          return {
            name: input.name ?? '',
            type: input.type ?? el.tagName.toLowerCase(),
            label,
          };
        },
      );
      return {
        action: form.action,
        method: (form.method || 'get').toLowerCase(),
        fields,
      };
    });
    return {
      url: location.href,
      html: document.documentElement.outerHTML,
      title: document.title,
      text: (document.body?.innerText ?? '').slice(0, 50_000),
      links,
      forms,
    };
  });
}

function wallFromSnapshot(
  snapshot: BrowserPageSnapshot,
): BrowserNavigateResult | null {
  const wall = detectLoginWall(snapshot.url, snapshot.html);
  if (wall.kind === 'captcha') {
    return { stopped: true, status: 'captcha', url: snapshot.url };
  }
  if (wall.kind === 'login' || wall.kind === 'second_factor') {
    return { stopped: true, status: 'login_required', url: snapshot.url };
  }
  return null;
}

export class PuppeteerBrowserDriver implements BrowserDriver {
  private readonly sessions = new Map<string, WorkspaceSession>();

  private scheduleIdleClose(workspaceId: string): void {
    const session = this.sessions.get(workspaceId);
    if (!session) {
      return;
    }
    if (session.idleTimer) {
      clearTimeout(session.idleTimer);
    }
    const timer = setTimeout(() => {
      void this.closeWorkspace(workspaceId);
    }, IDLE_CLOSE_MS);
    timer.unref();
    session.idleTimer = timer;
  }

  private async ensureSession(
    workspaceId: string,
    profileDir: string,
  ): Promise<WorkspaceSession> {
    const existing = this.sessions.get(workspaceId);
    if (existing) {
      this.scheduleIdleClose(workspaceId);
      return existing;
    }
    mkdirSync(profileDir, { recursive: true });
    const { browser, page } = await connect({
      headless: false,
      customConfig: { userDataDir: profileDir },
      args: [`--user-data-dir=${profileDir}`],
    });
    const session: WorkspaceSession = {
      browser: browser as Browser,
      page: page as Page,
      idleTimer: null,
    };
    this.sessions.set(workspaceId, session);
    this.scheduleIdleClose(workspaceId);
    return session;
  }

  private async afterNavigation(
    page: Page,
    workspaceId: string,
  ): Promise<BrowserNavigateResult> {
    const snapshot = await snapshotPage(page);
    const wall = wallFromSnapshot(snapshot);
    if (wall) {
      return wall;
    }
    this.scheduleIdleClose(workspaceId);
    return { ok: true, url: snapshot.url, title: snapshot.title };
  }

  async open(
    workspaceId: string,
    profileDir: string,
    url: string,
  ): Promise<BrowserNavigateResult> {
    const { page } = await this.ensureSession(workspaceId, profileDir);
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    return this.afterNavigation(page, workspaceId);
  }

  async read(workspaceId: string): Promise<BrowserPageSnapshot> {
    const session = this.sessions.get(workspaceId);
    if (!session) {
      throw new Error('Browser is not open for this workspace');
    }
    this.scheduleIdleClose(workspaceId);
    return snapshotPage(session.page);
  }

  async setViewport(
    workspaceId: string,
    width: number,
    height: number,
  ): Promise<{ ok: true }> {
    const session = this.sessions.get(workspaceId);
    if (!session) {
      throw new Error('Browser is not open for this workspace');
    }
    await session.page.setViewport({ width, height });
    this.scheduleIdleClose(workspaceId);
    return { ok: true };
  }

  async evaluatePage<T>(
    workspaceId: string,
    pageFn: () => T,
  ): Promise<T> {
    const session = this.sessions.get(workspaceId);
    if (!session) {
      throw new Error('Browser is not open for this workspace');
    }
    const result = await session.page.evaluate(pageFn);
    this.scheduleIdleClose(workspaceId);
    return result as T;
  }

  async screenshot(
    workspaceId: string,
    filePath: string,
  ): Promise<{ path: string }> {
    const session = this.sessions.get(workspaceId);
    if (!session) {
      throw new Error('Browser is not open for this workspace');
    }
    mkdirSync(dirname(filePath), { recursive: true });
    await session.page.screenshot({ path: filePath, type: 'png' });
    this.scheduleIdleClose(workspaceId);
    return { path: filePath };
  }

  async click(
    workspaceId: string,
    selector: string,
  ): Promise<BrowserNavigateResult> {
    const session = this.sessions.get(workspaceId);
    if (!session) {
      throw new Error('Browser is not open for this workspace');
    }
    await session.page.click(selector);
    await session.page
      .waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30_000 })
      .catch(() => undefined);
    return this.afterNavigation(session.page, workspaceId);
  }

  async type(
    workspaceId: string,
    selector: string,
    text: string,
  ): Promise<{ ok: true }> {
    const session = this.sessions.get(workspaceId);
    if (!session) {
      throw new Error('Browser is not open for this workspace');
    }
    await session.page.click(selector);
    await session.page.type(selector, text, { delay: 0 });
    this.scheduleIdleClose(workspaceId);
    return { ok: true };
  }

  async waitFor(
    workspaceId: string,
    selector: string,
    timeoutMs: number,
  ): Promise<{ ok: true }> {
    const session = this.sessions.get(workspaceId);
    if (!session) {
      throw new Error('Browser is not open for this workspace');
    }
    await session.page.waitForSelector(selector, { timeout: timeoutMs });
    this.scheduleIdleClose(workspaceId);
    return { ok: true };
  }

  async download(
    workspaceId: string,
    selector: string,
    destPath: string,
  ): Promise<{ path: string }> {
    const session = this.sessions.get(workspaceId);
    if (!session) {
      throw new Error('Browser is not open for this workspace');
    }
    const client = await session.page.createCDPSession();
    await client.send('Page.setDownloadBehavior', {
      behavior: 'allow',
      downloadPath: dirname(destPath),
    });
    mkdirSync(dirname(destPath), { recursive: true });
    await session.page.click(selector);
    await new Promise((resolve) => setTimeout(resolve, 2000));
    this.scheduleIdleClose(workspaceId);
    return { path: destPath };
  }

  async describeInput(
    workspaceId: string,
    selector: string,
  ): Promise<{
    type?: string;
    autocomplete?: string;
    name?: string;
    id?: string;
  } | null> {
    const session = this.sessions.get(workspaceId);
    if (!session) {
      throw new Error('Browser is not open for this workspace');
    }
    return session.page.$eval(selector, (el) => {
      const input = el as HTMLInputElement;
      return {
        type: input.type,
        autocomplete: input.autocomplete,
        name: input.name,
        id: input.id,
      };
    });
  }

  async setCookie(
    workspaceId: string,
    profileDir: string,
    cookie: { name: string; value: string; url: string },
  ): Promise<void> {
    const { page } = await this.ensureSession(workspaceId, profileDir);
    const parsed = new URL(cookie.url);
    await page.setCookie({
      name: cookie.name,
      value: cookie.value,
      url: cookie.url,
      domain: parsed.hostname,
      path: '/',
    });
    this.scheduleIdleClose(workspaceId);
  }

  async getCookie(
    workspaceId: string,
    profileDir: string,
    name: string,
    url: string,
  ): Promise<string | null> {
    const { page } = await this.ensureSession(workspaceId, profileDir);
    const cookies = await page.cookies(url);
    const match = cookies.find((c) => c.name === name);
    this.scheduleIdleClose(workspaceId);
    return match?.value ?? null;
  }

  async closeWorkspace(workspaceId: string): Promise<void> {
    const session = this.sessions.get(workspaceId);
    if (!session) {
      return;
    }
    if (session.idleTimer) {
      clearTimeout(session.idleTimer);
    }
    this.sessions.delete(workspaceId);
    await session.browser.close().catch(() => undefined);
  }

  async shutdown(): Promise<void> {
    const ids = [...this.sessions.keys()];
    await Promise.all(ids.map((id) => this.closeWorkspace(id)));
  }
}