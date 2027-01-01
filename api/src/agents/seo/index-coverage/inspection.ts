/** Normalize inspection payloads from the URL Inspection API (flexible shape). */

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  return value as Record<string, unknown>;
}

export function indexStatusResult(inspection: unknown): Record<string, unknown> | null {
  const root = asRecord(inspection);
  // The Search Console client returns the whole HTTP answer, with the result in `data`.
  const body = asRecord(root?.data) ?? root;
  const data = asRecord(body?.inspectionResult) ?? body;
  return asRecord(data?.indexStatusResult);
}

export function inspectionVerdict(inspection: unknown): string | null {
  const status = indexStatusResult(inspection);
  const verdict = status?.verdict;
  return typeof verdict === 'string' ? verdict : null;
}

export function googleCoverageState(inspection: unknown): string | null {
  const status = indexStatusResult(inspection);
  const state = status?.coverageState;
  return typeof state === 'string' ? state : null;
}

export function pageFetchState(inspection: unknown): string | null {
  const status = indexStatusResult(inspection);
  const state = status?.pageFetchState;
  return typeof state === 'string' ? state : null;
}

export function lastCrawlTime(inspection: unknown): string | null {
  const status = indexStatusResult(inspection);
  const time = status?.lastCrawlTime;
  return typeof time === 'string' ? time : null;
}

export function isIndexedByGoogle(inspection: unknown): boolean {
  const verdict = inspectionVerdict(inspection);
  if (verdict === 'PASS') {
    return true;
  }
  const coverage = googleCoverageState(inspection)?.toLowerCase() ?? '';
  if (coverage.includes('indexed') && !coverage.includes('not indexed')) {
    return true;
  }
  return false;
}

export function isGoogleSoft404(inspection: unknown): boolean {
  const fetchState = pageFetchState(inspection)?.toUpperCase() ?? '';
  if (fetchState.includes('SOFT_404')) {
    return true;
  }
  const coverage = googleCoverageState(inspection)?.toLowerCase() ?? '';
  return coverage.includes('soft 404');
}