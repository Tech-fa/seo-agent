export interface BrowserPageSnapshot {
  url: string;
  html: string;
  title: string;
  text: string;
  links: { href: string; text: string }[];
  forms: {
    action: string;
    method: string;
    fields: { name: string; type: string; label: string }[];
  }[];
}

export interface BrowserOpenResult {
  ok: true;
  url: string;
  title: string;
}

export type BrowserWallStop =
  | { stopped: true; status: 'login_required'; url: string }
  | { stopped: true; status: 'captcha'; url: string };

export type BrowserNavigateResult = BrowserOpenResult | BrowserWallStop;

export interface BrowserDriver {
  open(
    workspaceId: string,
    profileDir: string,
    url: string,
  ): Promise<BrowserNavigateResult>;
  read(workspaceId: string): Promise<BrowserPageSnapshot>;
  screenshot(workspaceId: string, filePath: string): Promise<{ path: string }>;
  click(workspaceId: string, selector: string): Promise<BrowserNavigateResult>;
  type(
    workspaceId: string,
    selector: string,
    text: string,
  ): Promise<{ ok: true }>;
  waitFor(
    workspaceId: string,
    selector: string,
    timeoutMs: number,
  ): Promise<{ ok: true }>;
  download(
    workspaceId: string,
    selector: string,
    destPath: string,
  ): Promise<{ path: string }>;
  describeInput(
    workspaceId: string,
    selector: string,
  ): Promise<{
    type?: string;
    autocomplete?: string;
    name?: string;
    id?: string;
  } | null>;
  setCookie(
    workspaceId: string,
    profileDir: string,
    cookie: { name: string; value: string; url: string },
  ): Promise<void>;
  getCookie(
    workspaceId: string,
    profileDir: string,
    name: string,
    url: string,
  ): Promise<string | null>;
  setViewport(
    workspaceId: string,
    width: number,
    height: number,
  ): Promise<{ ok: true }>;

  evaluatePage<T>(workspaceId: string, pageFn: () => T): Promise<T>;

  closeWorkspace(workspaceId: string): Promise<void>;
  shutdown(): Promise<void>;
}