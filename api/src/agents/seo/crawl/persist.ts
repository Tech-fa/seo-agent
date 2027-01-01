import type { IStoreService } from '../../../core/sdk';
import { LEAD_TRACKING_FINDING_CATEGORY } from '../lead-tracking/types';
import { SEO_AI_CRAWLERS_COLLECTION } from './ai-crawlers';
import type { CrawlResult, SeoFindingDocument, SeoPageDocument } from './types';

export const SEO_CRAWLS_COLLECTION = 'seo_crawls';
export const SEO_PAGES_COLLECTION = 'seo_pages';
export const SEO_FINDINGS_COLLECTION = 'seo_findings';

/**
 * Findings of earlier crawls. The lead tracking finding is left out: a crawl
 * cannot settle it alone, so it must not count it as fixed.
 */
export function loadPreviousFindings(
  store: IStoreService,
): SeoFindingDocument[] {
  const docs = store.find(SEO_FINDINGS_COLLECTION, {
    filters: [
      { path: 'category', op: 'neq', value: LEAD_TRACKING_FINDING_CATEGORY },
    ],
    limit: 5000,
  });
  return docs as unknown as SeoFindingDocument[];
}

export function loadCurrentCrawlId(store: IStoreService): string | null {
  const crawls = store.find(SEO_CRAWLS_COLLECTION, {
    sort: [{ path: 'finishedAt', direction: 'desc' }],
    limit: 1,
  }) as { id: string }[];
  return crawls[0]?.id ?? null;
}

export function persistCrawlResult(
  store: IStoreService,
  result: CrawlResult,
): void {
  store.put(SEO_CRAWLS_COLLECTION, { ...result.crawl });

  const previousPages = store.find(SEO_PAGES_COLLECTION, { limit: 1 });
  if (previousPages.length > 0) {
    const toDelete = store.find(SEO_PAGES_COLLECTION, { limit: 5000 });
    for (const doc of toDelete) {
      store.delete(SEO_PAGES_COLLECTION, doc.id as string);
    }
  }

  for (const page of result.pages) {
    const doc: SeoPageDocument = { ...page, crawlId: result.crawl.id };
    const id = `${result.crawl.id}:${page.finalUrl}`;
    store.put(SEO_PAGES_COLLECTION, { ...doc, id } as Record<string, unknown> & {
      id: string;
    });
  }

  for (const doc of store.find(SEO_AI_CRAWLERS_COLLECTION, {})) {
    store.delete(SEO_AI_CRAWLERS_COLLECTION, doc.id);
  }
  for (const row of result.aiCrawlers) {
    store.put(SEO_AI_CRAWLERS_COLLECTION, { ...row, id: `${result.crawl.id}:${row.crawler}` });
  }

  const existing = loadPreviousFindings(store);
  for (const doc of existing) {
    store.delete(SEO_FINDINGS_COLLECTION, doc.id);
  }
  for (const finding of result.findings) {
    store.put(SEO_FINDINGS_COLLECTION, { ...finding });
  }
}