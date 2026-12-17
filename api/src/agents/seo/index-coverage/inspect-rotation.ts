import { normalizeComparableUrl } from './url-normalize';
import type { InspectionSnapshot } from './coverage-report';

export function pickUrlsToInspect(
  sitemapUrls: string[],
  inspections: InspectionSnapshot[],
  maxCalls: number,
): string[] {
  if (maxCalls <= 0) {
    return [];
  }
  const inspectedAt = new Map<string, string | null>();
  for (const row of inspections) {
    const key = normalizeComparableUrl(row.url);
    if (!key) {
      continue;
    }
    const prev = inspectedAt.get(key);
    if (!prev || new Date(row.inspectedAt).getTime() > new Date(prev).getTime()) {
      inspectedAt.set(key, row.inspectedAt);
    }
  }

  const candidates: Array<{ url: string; inspectedAt: number }> = [];
  for (const url of sitemapUrls) {
    const key = normalizeComparableUrl(url);
    if (!key) {
      continue;
    }
    const at = inspectedAt.get(key);
    candidates.push({
      url: key,
      inspectedAt: at ? new Date(at).getTime() : 0,
    });
  }

  candidates.sort((a, b) => a.inspectedAt - b.inspectedAt);
  return candidates.slice(0, maxCalls).map((c) => c.url);
}