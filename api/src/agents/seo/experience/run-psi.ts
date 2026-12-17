import type { IBrowserService, IStoreService } from '../../../core/sdk';
import { cwvFindingsFromFieldData } from './psi-findings';
import { parsePsiResponse } from './psi-parse';
import { storePsiDocument } from './psi-store';
import type { PsiClient, PsiStrategy } from './types';
import { runMobileCheck } from './mobile-check';
import { upsertExperienceFindings } from './experience-findings';

const STRATEGIES: PsiStrategy[] = ['mobile', 'desktop'];

export async function runPsiForUrls(params: {
  store: IStoreService;
  workspaceId: string;
  instanceId: string;
  urls: string[];
  client: PsiClient;
  browser?: IBrowserService;
  mobileScreenshotDir?: string;
  runId?: string;
}): Promise<{ urlCount: number; findingCount: number }> {
  const fetchedAt = new Date().toISOString();
  const runId = params.runId ?? `psi-${fetchedAt.slice(0, 10)}`;
  const allFindings: import('../crawl/types').SeoFindingDocument[] = [];

  for (const url of params.urls) {
    for (const strategy of STRATEGIES) {
      const body = await params.client.runPageSpeed(url, strategy);
      const { document, field } = parsePsiResponse(body, {
        url,
        strategy,
        workspaceId: params.workspaceId,
        instanceId: params.instanceId,
        fetchedAt,
      });
      storePsiDocument(params.store, document);
      if (field && strategy === 'mobile') {
        allFindings.push(
          ...cwvFindingsFromFieldData({ runId, url: document.url, field, strategy }),
        );
      }
    }

    if (params.browser && params.mobileScreenshotDir) {
      const mobileFindings = await runMobileCheck({
        workspaceId: params.workspaceId,
        instanceId: params.instanceId,
        url,
        runId,
        screenshotDir: params.mobileScreenshotDir,
        browser: params.browser,
      });
      allFindings.push(...mobileFindings);
    }
  }

  upsertExperienceFindings(params.store, allFindings);
  return { urlCount: params.urls.length, findingCount: allFindings.length };
}