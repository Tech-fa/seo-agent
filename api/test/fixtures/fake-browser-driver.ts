import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { detectLoginWall } from '../../src/core/browser/login-wall';
import type {
  BrowserDriver,
  BrowserNavigateResult,
  BrowserPageSnapshot,
} from '../../src/core/browser/browser.types';

const FIXTURE_HTML = join(__dirname, 'pages');

interface PageState {
  url: string;
  html: string;
  fields: Record<
    string,
    { type?: string; autocomplete?: string; name?: string; id?: string }
  >;
}

function wallFrom(url: string, html: string): BrowserNavigateResult | null {
  const wall = detectLoginWall(url, html);
  if (wall.kind === 'captcha') {
    return { stopped: true, status: 'captcha', url };
  }
  if (wall.kind === 'login' || wall.kind === 'second_factor') {
    return { stopped: true, status: 'login_required', url };
  }
  return null;
}

function snapshotFrom(state: PageState): BrowserPageSnapshot {
  return {
    url: state.url,
    html: state.html,
    title: 'fixture',
    text: state.html.replace(/<[^>]+>/g, ' ').slice(0, 5000),
    links: [],
    forms: [],
  };
}

export class FakeBrowserDriver implements BrowserDriver {
  private readonly pages = new Map<string, PageState>();
  private readonly cookies = new Map<string, Map<string, string>>();

  setFixture(workspaceId: string, file: string, url: string): void {
    const html = readFileSync(join(FIXTURE_HTML, file), 'utf8');
    const fields: PageState['fields'] = {};
    if (file === 'password-form.html') {
      fields['#pass'] = { type: 'password', name: 'pass', id: 'pass' };
      fields['input[name="user"]'] = { type: 'text', name: 'user' };
    }
    this.pages.set(workspaceId, { url, html, fields });
  }

  setField(
    workspaceId: string,
    selector: string,
    descriptor: {
      type?: string;
      autocomplete?: string;
      name?: string;
      id?: string;
    },
  ): void {
    const state = this.pages.get(workspaceId);
    if (!state) {
      throw new Error('setFixture first');
    }
    state.fields[selector] = descriptor;
  }

  async open(
    workspaceId: string,
    _profileDir: string,
    url: string,
  ): Promise<BrowserNavigateResult> {
    let state = this.pages.get(workspaceId);
    if (!state) {
      state = {
        url,
        html: '<html><body><h1>empty</h1></body></html>',
        fields: {},
      };
      this.pages.set(workspaceId, state);
    } else {
      state.url = url;
    }
    const wall = wallFrom(state.url, state.html);
    if (wall) {
      return wall;
    }
    return { ok: true, url: state.url, title: 'fixture' };
  }

  async read(workspaceId: string): Promise<BrowserPageSnapshot> {
    const state = this.pages.get(workspaceId);
    if (!state) {
      throw new Error('no page');
    }
    return snapshotFrom(state);
  }

  async screenshot(): Promise<{ path: string }> {
    return { path: '/tmp/x.png' };
  }

  async setViewport(): Promise<{ ok: true }> {
    return { ok: true };
  }

  async evaluatePage<T>(workspaceId: string, pageFn: () => T): Promise<T> {
    const state = this.pages.get(workspaceId);
    if (!state) {
      throw new Error('no page');
    }
    void state;
    return pageFn();
  }

  async click(workspaceId: string): Promise<BrowserNavigateResult> {
    const state = this.pages.get(workspaceId);
    if (!state) {
      throw new Error('no page');
    }
    return { ok: true, url: state.url, title: 'fixture' };
  }

  async type(): Promise<{ ok: true }> {
    return { ok: true };
  }

  async waitFor(): Promise<{ ok: true }> {
    return { ok: true };
  }

  async download(): Promise<{ path: string }> {
    return { path: '/tmp/f.bin' };
  }

  async describeInput(workspaceId: string, selector: string) {
    const state = this.pages.get(workspaceId);
    return state?.fields[selector] ?? null;
  }

  async setCookie(
    workspaceId: string,
    _profileDir: string,
    cookie: { name: string; value: string },
  ): Promise<void> {
    let jar = this.cookies.get(workspaceId);
    if (!jar) {
      jar = new Map();
      this.cookies.set(workspaceId, jar);
    }
    jar.set(cookie.name, cookie.value);
  }

  async getCookie(
    workspaceId: string,
    _profileDir: string,
    name: string,
  ): Promise<string | null> {
    return this.cookies.get(workspaceId)?.get(name) ?? null;
  }

  async closeWorkspace(workspaceId: string): Promise<void> {
    this.pages.delete(workspaceId);
  }

  async shutdown(): Promise<void> {
    this.pages.clear();
    this.cookies.clear();
  }
}