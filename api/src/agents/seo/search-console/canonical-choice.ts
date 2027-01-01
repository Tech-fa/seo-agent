import { indexStatusResult } from '../index-coverage/inspection';
import { normalizeComparableUrl } from '../index-coverage/url-normalize';

export interface CanonicalDifference {
  url: string;
  /** Null when Google saw no canonical on the page. */
  declared: string | null;
  chosenByGoogle: string;
  inspectedAt: string;
}

export interface StoredInspection {
  url: string;
  inspectedAt: string;
  inspection: unknown;
}

function canonicalOf(value: unknown): string | null {
  const url = typeof value === 'string' ? normalizeComparableUrl(value) : null;
  // %c3 and %C3 are the same.
  return url?.replace(/%[0-9a-f]{2}/gi, (escape) => escape.toUpperCase()) ?? null;
}

/**
 * Pages for which Google uses another canonical than the page declares. A page
 * that declares none asks for its own address, unless it redirects.
 */
export function findCanonicalDifferences(inspections: StoredInspection[]): {
  inspected: number;
  differences: CanonicalDifference[];
} {
  const latest = new Map<string, StoredInspection>();
  for (const entry of inspections) {
    const key = canonicalOf(entry.url);
    if (key && entry.inspectedAt > (latest.get(key)?.inspectedAt ?? '')) {
      latest.set(key, entry);
    }
  }
  let inspected = 0;
  const differences: CanonicalDifference[] = [];
  for (const [url, { inspection, inspectedAt }] of latest) {
    const status = indexStatusResult(inspection);
    const chosenByGoogle = canonicalOf(status?.googleCanonical);
    if (!chosenByGoogle) {
      continue;
    }
    inspected += 1;
    const declared = canonicalOf(status?.userCanonical);
    const isRedirect = /redirect/i.test(String(status?.coverageState));
    if (declared === null && isRedirect) {
      continue;
    }
    if (chosenByGoogle !== (declared ?? url)) {
      differences.push({ url, declared, chosenByGoogle, inspectedAt });
    }
  }
  return { inspected, differences };
}
