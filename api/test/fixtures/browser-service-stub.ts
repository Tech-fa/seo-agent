import type { BrowserService } from '../../src/core/browser/browser.service';

export function createBrowserServiceStub(): BrowserService {
  return {
    moduleId: 'browser',
  } as unknown as BrowserService;
}