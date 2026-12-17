import { ulid } from 'ulid';
import type { IStoreService } from '../../../core/sdk';
import { SEO_FINDINGS_COLLECTION } from '../crawl/persist';
import type { SeoFindingDocument } from '../crawl/types';
import { SEO_INDEX_COVERAGE_COLLECTION, SEO_INDEX_DECISIONS_COLLECTION } from './types';
import type { IndexCoverageReport, IndexDecision } from './types';
import { normalizeComparableUrl } from './url-normalize';

export type DecideRefusalCode =
  | 'missing_reason'
  | 'unknown_url'
  | 'missing_coverage_report';

export interface DecideIndexInput {
  url: string;
  decision: IndexDecision;
  reason?: string;
}

export interface DecideIndexResult {
  ok: true;
  decisionId: string;
  findingId?: string;
}

export interface DecideIndexRefusal {
  ok: false;
  code: DecideRefusalCode;
  message: string;
}

function notIndexedUrls(report: IndexCoverageReport): Set<string> {
  const set = new Set<string>();
  for (const entry of report.sitemapNotIndexed) {
    const key = normalizeComparableUrl(entry.url);
    if (key) {
      set.add(key);
    }
  }
  return set;
}

function latestCoverageReport(
  store: IStoreService,
  instanceId: string,
): IndexCoverageReport | null {
  const rows = store.find(SEO_INDEX_COVERAGE_COLLECTION, {
    instanceId,
    sort: [{ path: 'generatedAt', direction: 'desc' }],
    limit: 1,
  });
  return (rows[0] as unknown as IndexCoverageReport | undefined) ?? null;
}

function createExcludeFinding(
  crawlId: string | null,
  url: string,
  reason: string,
): SeoFindingDocument {
  const fingerprint = `index-exclude:${url}`;
  return {
    id: ulid(),
    crawlId: crawlId ?? 'index-coverage',
    category: 'index-exclude',
    severity: 'medium',
    url,
    evidence: { reason, kind: 'index_exclude_decision' },
    state: 'open',
    recommendation: true,
    fingerprint,
    firstSeenCrawlId: crawlId ?? 'index-coverage',
    lastSeenCrawlId: crawlId ?? 'index-coverage',
  };
}

export function decideIndexForUrl(
  store: IStoreService,
  instanceId: string,
  workspaceId: string,
  input: DecideIndexInput,
): DecideIndexResult | DecideIndexRefusal {
  const reason = input.reason?.trim() ?? '';
  if (!reason) {
    return {
      ok: false,
      code: 'missing_reason',
      message: 'A reason is required for index decisions.',
    };
  }

  const report = latestCoverageReport(store, instanceId);
  if (!report) {
    return {
      ok: false,
      code: 'missing_coverage_report',
      message: 'Run the index coverage report before deciding.',
    };
  }

  const normalized = normalizeComparableUrl(input.url);
  if (!normalized || !notIndexedUrls(report).has(normalized)) {
    return {
      ok: false,
      code: 'unknown_url',
      message: 'URL is not listed as in-sitemap and not indexed.',
    };
  }

  const id = Buffer.from(normalized).toString('base64url');
  const decidedAt = new Date().toISOString();
  store.put(SEO_INDEX_DECISIONS_COLLECTION, {
    id,
    instanceId,
    workspaceId,
    url: normalized,
    decision: input.decision,
    reason,
    decidedAt,
  });

  let findingId: string | undefined;
  if (input.decision === 'exclude') {
    const finding = createExcludeFinding(null, normalized, reason);
    store.put(SEO_FINDINGS_COLLECTION, { ...finding });
    findingId = finding.id;
  }

  return { ok: true, decisionId: id, findingId };
}