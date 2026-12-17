import type { IBrowserService } from '../../../core/sdk';
import type {
  BrowserIndexingFlow,
  BrowserIndexingFlowLoginWall,
  BrowserIndexingFlowResult,
} from './request-indexing';

function searchConsolePropertyUrl(propertyUrl: string): string {
  const encoded = encodeURIComponent(propertyUrl);
  return `https://search.google.com/search-console?resource_id=${encoded}`;
}

/**
 * Drive Search Console URL inspection → Request indexing for one URL.
 * Selectors are best-effort; login walls stop the instance via the caller.
 */
export const defaultSearchConsoleIndexingFlow: BrowserIndexingFlow = async (
  browser,
  workspaceId,
  instanceId,
  url,
  propertyUrl,
) => {
  const openResult = await browser.open(
    workspaceId,
    searchConsolePropertyUrl(propertyUrl),
    instanceId,
  );
  if ('stopped' in openResult && openResult.stopped) {
    const wall: BrowserIndexingFlowLoginWall = {
      ok: false,
      code: 'login_required',
      url: openResult.url,
    };
    return wall;
  }

  const inspectSelector = 'input[aria-label*="Inspect"], input[placeholder*="Inspect"]';
  await browser.waitFor(workspaceId, inspectSelector, 30_000);
  await browser.type(workspaceId, inspectSelector, url);
  await browser.click(workspaceId, 'button[aria-label*="Enter"], button[type="submit"]');
  await browser.waitFor(workspaceId, 'button, [role="button"]', 30_000);

  const requestSelectors = [
    'button[aria-label*="Request indexing"]',
    '[data-request-indexing]',
    'button[jsname*="request"]',
  ];
  let clicked = false;
  for (const selector of requestSelectors) {
    try {
      await browser.waitFor(workspaceId, selector, 8_000);
      await browser.click(workspaceId, selector);
      clicked = true;
      break;
    } catch {
      // try next selector
    }
  }
  if (!clicked) {
    throw new Error('request_indexing_control_not_found');
  }

  const result: BrowserIndexingFlowResult = { ok: true, outcome: 'requested' };
  return result;
};