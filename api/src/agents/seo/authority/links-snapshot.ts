import { readFileSync } from 'node:fs';
import type { IBrowserService } from '../../../core/sdk';
import { persistLinksSnapshot } from './links-diff';

function searchConsoleLinksUrl(propertyUrl: string): string {
  const encoded = encodeURIComponent(propertyUrl);
  return `https://search.google.com/search-console/links?resource_id=${encoded}`;
}

export type LinksSnapshotFlowResult =
  | { ok: true; exportText: string }
  | { ok: false; code: 'login_required' | 'captcha'; url: string }
  | { ok: false; code: string; message?: string };

export type LinksSnapshotPublicResult =
  | { ok: true; snapshotId: string; domains: string[] }
  | LinksSnapshotFlowResult;

export type LinksSnapshotFlow = (
  browser: IBrowserService,
  workspaceId: string,
  instanceId: string,
  propertyUrl: string,
  destPath: string,
) => Promise<LinksSnapshotFlowResult>;

export const defaultLinksSnapshotFlow: LinksSnapshotFlow = async (
  browser,
  workspaceId,
  instanceId,
  propertyUrl,
  destPath,
) => {
  const openResult = await browser.open(
    workspaceId,
    searchConsoleLinksUrl(propertyUrl),
    instanceId,
  );
  if ('stopped' in openResult && openResult.stopped) {
    return {
      ok: false,
      code: openResult.status === 'captcha' ? 'captcha' : 'login_required',
      url: openResult.url,
    };
  }

  const exportSelectors = [
    'button[aria-label*="Export"]',
    'button[aria-label*="Download"]',
    '[data-export]',
  ];
  let exported = false;
  for (const selector of exportSelectors) {
    try {
      await browser.waitFor(workspaceId, selector, 8_000);
      await browser.download(workspaceId, selector, destPath);
      exported = true;
      break;
    } catch {
      // try next control
    }
  }
  if (!exported) {
    return {
      ok: false,
      code: 'links_export_not_found',
      message: 'Could not find Search Console links export control',
    };
  }
  const exportText = readFileSync(destPath, 'utf8');
  return { ok: true, exportText };
};

let linksSnapshotFlowForTests: LinksSnapshotFlow | null = null;

export function setLinksSnapshotFlowForTests(
  flow: LinksSnapshotFlow | null,
): void {
  linksSnapshotFlowForTests = flow;
}

export async function runLinksSnapshot(input: {
  store: Parameters<typeof persistLinksSnapshot>[0]['store'];
  workspaceId: string;
  instanceId: string;
  propertyUrl: string;
  destPath: string;
  browser?: IBrowserService;
  exportText?: string;
}): Promise<LinksSnapshotPublicResult> {
  let exportText = input.exportText;
  if (!exportText) {
    if (!input.browser) {
      return { ok: false, code: 'missing_browser', message: 'Browser required' };
    }
    const flow = linksSnapshotFlowForTests ?? defaultLinksSnapshotFlow;
    const flowResult = await flow(
      input.browser,
      input.workspaceId,
      input.instanceId,
      input.propertyUrl,
      input.destPath,
    );
    if (!flowResult.ok) {
      return flowResult;
    }
    exportText = flowResult.exportText;
  }
  const snapshot = persistLinksSnapshot({
    store: input.store,
    instanceId: input.instanceId,
    workspaceId: input.workspaceId,
    exportText,
  });
  return {
    ok: true,
    snapshotId: snapshot.id,
    domains: snapshot.domains,
  };
}