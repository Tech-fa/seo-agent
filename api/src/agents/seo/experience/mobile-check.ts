import { join } from 'node:path';
import type { IBrowserService } from '../../../core/sdk';
import { findingFingerprint } from '../crawl/findings';
import type { SeoFindingDocument } from '../crawl/types';
import { mobilePageAudit } from './mobile-page-audit';

export const MOBILE_VIEWPORT = { width: 390, height: 844 } as const;

export interface MobileCheckInput {
  workspaceId: string;
  instanceId: string;
  url: string;
  runId: string;
  screenshotDir: string;
  browser: IBrowserService;
}

export async function runMobileCheck(
  input: MobileCheckInput,
): Promise<SeoFindingDocument[]> {
  const open = await input.browser.open(
    input.workspaceId,
    input.url,
    input.instanceId,
  );
  if ('stopped' in open && open.stopped) {
    throw new Error(`mobile_check_blocked_${open.status}`);
  }

  await input.browser.setViewport(
    input.workspaceId,
    MOBILE_VIEWPORT.width,
    MOBILE_VIEWPORT.height,
  );

  const audit = await input.browser.evaluatePage(
    input.workspaceId,
    mobilePageAudit,
  );

  const findings: SeoFindingDocument[] = [];
  const screenshotPath = join(
    input.screenshotDir,
    `mobile-${Buffer.from(input.url).toString('base64url').slice(0, 32)}.png`,
  );
  await input.browser.screenshot(input.workspaceId, screenshotPath);

  if (audit.hasHorizontalOverflow) {
    const detail = `${audit.documentScrollWidth}px>${audit.viewportWidth}px`;
    findings.push({
      id: findingFingerprint('mobile-horizontal-overflow', input.url, detail),
      crawlId: input.runId,
      category: 'mobile-horizontal-overflow',
      severity: 'medium',
      url: input.url,
      evidence: {
        documentScrollWidth: audit.documentScrollWidth,
        viewportWidth: audit.viewportWidth,
        screenshotPath,
      },
      state: 'open',
      recommendation: true,
      fingerprint: findingFingerprint(
        'mobile-horizontal-overflow',
        input.url,
        detail,
      ),
      firstSeenCrawlId: input.runId,
      lastSeenCrawlId: input.runId,
      resolvedAt: null,
    });
  }

  if (audit.tinyTextSamples.length > 0) {
    const detail = `min${audit.tinyTextSamples[0]?.fontSizePx ?? 0}px`;
    findings.push({
      id: findingFingerprint('mobile-tiny-text', input.url, detail),
      crawlId: input.runId,
      category: 'mobile-tiny-text',
      severity: 'low',
      url: input.url,
      evidence: {
        samples: audit.tinyTextSamples,
        screenshotPath,
      },
      state: 'open',
      recommendation: true,
      fingerprint: findingFingerprint('mobile-tiny-text', input.url, detail),
      firstSeenCrawlId: input.runId,
      lastSeenCrawlId: input.runId,
      resolvedAt: null,
    });
  }

  return findings;
}