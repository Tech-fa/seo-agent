import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { join } from 'node:path';
import { resolveAppHome } from '../../config/app.config';
import type { BrowserDriver, BrowserNavigateResult } from './browser.types';
import type { IBrowserService } from './browser.service.interface';
import { PuppeteerBrowserDriver } from './puppeteer-driver';

@Injectable()
export class BrowserService implements IBrowserService, OnModuleDestroy {
  readonly moduleId = 'browser' as const;

  private driver: BrowserDriver = new PuppeteerBrowserDriver();
  private testDriver: BrowserDriver | null = null;

  async onModuleDestroy(): Promise<void> {
    await this.activeDriver().shutdown();
  }

  setDriverForTests(driver: BrowserDriver | null): void {
    this.testDriver = driver;
  }

  chromeProfileDir(workspaceId: string): string {
    return join(resolveAppHome(), 'chrome', workspaceId);
  }

  private activeDriver(): BrowserDriver {
    return this.testDriver ?? this.driver;
  }

  private profileDir(workspaceId: string): string {
    return this.chromeProfileDir(workspaceId);
  }

  open(
    workspaceId: string,
    url: string,
    _instanceId: string,
  ): Promise<BrowserNavigateResult> {
    return this.activeDriver().open(workspaceId, this.profileDir(workspaceId), url);
  }

  read(workspaceId: string) {
    return this.activeDriver().read(workspaceId);
  }

  screenshot(workspaceId: string, filePath: string) {
    return this.activeDriver().screenshot(workspaceId, filePath);
  }

  setViewport(workspaceId: string, width: number, height: number) {
    return this.activeDriver().setViewport(workspaceId, width, height);
  }

  evaluatePage<T>(workspaceId: string, pageFn: () => T) {
    return this.activeDriver().evaluatePage(workspaceId, pageFn);
  }

  click(workspaceId: string, selector: string) {
    return this.activeDriver().click(workspaceId, selector);
  }

  type(workspaceId: string, selector: string, text: string) {
    return this.activeDriver().type(workspaceId, selector, text);
  }

  waitFor(workspaceId: string, selector: string, timeoutMs: number) {
    return this.activeDriver().waitFor(workspaceId, selector, timeoutMs);
  }

  download(workspaceId: string, selector: string, destPath: string) {
    return this.activeDriver().download(workspaceId, selector, destPath);
  }

  describeInput(workspaceId: string, selector: string) {
    return this.activeDriver().describeInput(workspaceId, selector);
  }

  /** @internal Cookie persistence checks in browser.int-spec.ts */
  async integrationSetCookie(
    workspaceId: string,
    cookie: { name: string; value: string; url: string },
  ): Promise<void> {
    await this.activeDriver().setCookie(
      workspaceId,
      this.profileDir(workspaceId),
      cookie,
    );
  }

  /** @internal Cookie persistence checks in browser.int-spec.ts */
  async integrationGetCookie(
    workspaceId: string,
    name: string,
    url: string,
  ): Promise<string | null> {
    return this.activeDriver().getCookie(
      workspaceId,
      this.profileDir(workspaceId),
      name,
      url,
    );
  }

  /** @internal Closes Chrome for one workspace. */
  async integrationCloseWorkspace(workspaceId: string): Promise<void> {
    await this.activeDriver().closeWorkspace(workspaceId);
  }

  /** @internal Shuts down every workspace browser. */
  async integrationShutdown(): Promise<void> {
    await this.activeDriver().shutdown();
  }
}