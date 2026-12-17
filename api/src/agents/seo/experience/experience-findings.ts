import type { IStoreService } from '../../../core/sdk';
import type { SeoFindingDocument } from '../crawl/types';
import { SEO_FINDINGS_COLLECTION } from '../crawl/persist';

const EXPERIENCE_CATEGORIES = new Set([
  'mobile-horizontal-overflow',
  'mobile-tiny-text',
  'cwv-lcp',
  'cwv-inp',
  'cwv-cls',
]);

export function upsertExperienceFindings(
  store: IStoreService,
  newFindings: SeoFindingDocument[],
): void {
  const existing = store.find(SEO_FINDINGS_COLLECTION, { limit: 5000 });
  for (const doc of existing) {
    const cat = (doc as unknown as SeoFindingDocument).category;
    if (EXPERIENCE_CATEGORIES.has(cat)) {
      store.delete(SEO_FINDINGS_COLLECTION, doc.id as string);
    }
  }
  for (const finding of newFindings) {
    store.put(SEO_FINDINGS_COLLECTION, { ...finding });
  }
}