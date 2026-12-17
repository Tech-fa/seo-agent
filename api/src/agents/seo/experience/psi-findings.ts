import { findingFingerprint } from '../crawl/findings';
import type { SeoFindingDocument } from '../crawl/types';
import type { CruxFieldMetrics } from './types';
import {
  clsSeverity,
  inpSeverity,
  lcpSeverity,
} from './thresholds';

export function cwvFindingsFromFieldData(params: {
  runId: string;
  url: string;
  field: CruxFieldMetrics;
  strategy: string;
}): SeoFindingDocument[] {
  const findings: SeoFindingDocument[] = [];
  const { runId, url, field, strategy } = params;

  if (field.lcp) {
    const severity = lcpSeverity(field.lcp);
    if (severity) {
      const detail = `${field.lcp.p75}ms`;
      findings.push({
        id: findingFingerprint('cwv-lcp', url, detail),
        crawlId: runId,
        category: 'cwv-lcp',
        severity,
        url,
        evidence: {
          metric: 'LCP',
          p75: field.lcp.p75,
          category: field.lcp.category,
          strategy,
          urlId: field.urlId,
          originId: field.originId,
        },
        state: 'open',
        recommendation: true,
        fingerprint: findingFingerprint('cwv-lcp', url, detail),
        firstSeenCrawlId: runId,
        lastSeenCrawlId: runId,
        resolvedAt: null,
      });
    }
  }

  if (field.inp) {
    const severity = inpSeverity(field.inp);
    if (severity) {
      const detail = `${field.inp.p75}ms`;
      findings.push({
        id: findingFingerprint('cwv-inp', url, detail),
        crawlId: runId,
        category: 'cwv-inp',
        severity,
        url,
        evidence: {
          metric: 'INP',
          p75: field.inp.p75,
          category: field.inp.category,
          strategy,
        },
        state: 'open',
        recommendation: true,
        fingerprint: findingFingerprint('cwv-inp', url, detail),
        firstSeenCrawlId: runId,
        lastSeenCrawlId: runId,
        resolvedAt: null,
      });
    }
  }

  if (field.cls) {
    const severity = clsSeverity(field.cls);
    if (severity) {
      const detail = String(field.cls.p75);
      findings.push({
        id: findingFingerprint('cwv-cls', url, detail),
        crawlId: runId,
        category: 'cwv-cls',
        severity,
        url,
        evidence: {
          metric: 'CLS',
          p75: field.cls.p75,
          category: field.cls.category,
          strategy,
        },
        state: 'open',
        recommendation: true,
        fingerprint: findingFingerprint('cwv-cls', url, detail),
        firstSeenCrawlId: runId,
        lastSeenCrawlId: runId,
        resolvedAt: null,
      });
    }
  }

  return findings;
}