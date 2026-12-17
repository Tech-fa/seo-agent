import type {
  BrowserNavigateResult,
  BrowserPageSnapshot,
} from './browser.types';

/** Public contract for the `browser` core module. */
export interface IBrowserService {
  readonly moduleId: 'browser';

  open(
    workspaceId: string,
    url: string,
    instanceId: string,
  ): Promise<BrowserNavigateResult>;

  read(workspaceId: string): Promise<BrowserPageSnapshot>;

  screenshot(
    workspaceId: string,
    filePath: string,
  ): Promise<{ path: string }>;

  setViewport(
    workspaceId: string,
    width: number,
    height: number,
  ): Promise<{ ok: true }>;

  evaluatePage<T>(workspaceId: string, pageFn: () => T): Promise<T>;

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

  chromeProfileDir(workspaceId: string): string;

  /** @internal Tests inject a fake driver. */
  setDriverForTests(driver: import('./browser.types').BrowserDriver | null): void;
}