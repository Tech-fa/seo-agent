import { inspectionByUrl, type InspectionSnapshot } from './coverage-report';
import { isGoogleSoft404, isIndexedByGoogle } from './inspection';
import { normalizeComparableUrl } from './url-normalize';

/**
 * The URLs to inspect now, oldest inspection first: the pages of the sitemap, and the pages that are
 * in the report only because of their last inspection. Without a new one those would stay in it for good.
 */
export function pickUrlsToInspect(
  sitemapUrls: string[],
  inspections: InspectionSnapshot[],
  maxCalls: number,
): string[] {
  if (maxCalls <= 0) {
    return [];
  }
  const inspected = inspectionByUrl(inspections);

  const urls = new Set<string>();
  for (const url of sitemapUrls) {
    const key = normalizeComparableUrl(url);
    if (key) {
      urls.add(key);
    }
  }
  for (const [url, { inspection }] of inspected) {
    if (isIndexedByGoogle(inspection) || isGoogleSoft404(inspection)) {
      urls.add(url);
    }
  }

  const lastInspectedAt = (url: string): number => {
    const snapshot = inspected.get(url);
    return snapshot ? new Date(snapshot.inspectedAt).getTime() : 0;
  };
  return [...urls]
    .sort((a, b) => lastInspectedAt(a) - lastInspectedAt(b))
    .slice(0, maxCalls);
}
