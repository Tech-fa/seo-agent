import { checkLocalBusiness } from '../local-business/checks';
import { validateJsonLdParsed } from './schema-rules';
import type {
  CrawlFindingCategory,
  FindingCategory,
  FindingSeverity,
  PageFacts,
  SeoFindingDocument,
} from './types';

const RECOMMENDATION_CATEGORIES = new Set<FindingCategory>([
  'canonical',
  'redirect',
  'noindex',
  'robots',
  'status-code',
  'redirect-chain',
  'canonical-non-200',
  'recommended-business-details',
  'business-details-mismatch',
  'google-business-profile-link',
  'self-serving-reviews',
]);

export function findingFingerprint(
  category: FindingCategory,
  url: string,
  detail: string,
): string {
  return `${category}|${url}|${detail}`;
}

export function makeFinding(params: {
  crawlId: string;
  category: CrawlFindingCategory;
  severity: FindingSeverity;
  url: string;
  evidence: Record<string, unknown>;
  detail: string;
  recommendation?: boolean;
}): SeoFindingDocument {
  const fingerprint = findingFingerprint(
    params.category,
    params.url,
    params.detail,
  );
  return {
    id: fingerprint,
    crawlId: params.crawlId,
    category: params.category,
    severity: params.severity,
    url: params.url,
    evidence: params.evidence,
    state: 'open',
    recommendation: params.recommendation ?? RECOMMENDATION_CATEGORIES.has(params.category),
    fingerprint,
    firstSeenCrawlId: params.crawlId,
    lastSeenCrawlId: params.crawlId,
    resolvedAt: null,
  };
}

export function computeFindings(params: {
  crawlId: string;
  pages: PageFacts[];
  statusByUrl: Map<string, number>;
  /** Addresses that robots.txt keeps this crawl out of, so nothing is known about them. */
  unreadable: Set<string>;
}): SeoFindingDocument[] {
  const { crawlId, pages, statusByUrl, unreadable } = params;
  const findings: SeoFindingDocument[] = [];
  /** Each page once, because two addresses can lead to one page. */
  const titleMap = new Map<string, Set<string>>();

  for (const page of pages) {
    if (page.title) {
      const sameTitle = titleMap.get(page.title) ?? new Set<string>();
      sameTitle.add(page.finalUrl);
      titleMap.set(page.title, sameTitle);
    }

    if (page.status === 200 && !page.description) {
      findings.push(
        makeFinding({
          crawlId,
          category: 'missing-description',
          severity: 'medium',
          url: page.finalUrl,
          evidence: { title: page.title },
          detail: 'missing',
        }),
      );
    }

    const redirectHops = page.redirectChain.length - 1;
    if (redirectHops > 1) {
      findings.push(
        makeFinding({
          crawlId,
          category: 'redirect-chain',
          severity: 'medium',
          url: page.url,
          evidence: { chain: page.redirectChain },
          detail: page.redirectChain.join('>'),
        }),
      );
    }

    if (page.canonical && !unreadable.has(page.canonical)) {
      const canonStatus = statusByUrl.get(page.canonical);
      // The crawl does not fetch other hosts; those are `wrong-domain` findings.
      const isElsewhere =
        new URL(page.canonical).hostname !== new URL(page.finalUrl).hostname;
      if (canonStatus !== 200 && !(canonStatus === undefined && isElsewhere)) {
        findings.push(
          makeFinding({
            crawlId,
            category: 'canonical-non-200',
            severity: 'high',
            url: page.finalUrl,
            evidence: {
              canonical: page.canonical,
              canonicalStatus: canonStatus ?? null,
            },
            detail: page.canonical,
          }),
        );
      }
    }

    for (const link of page.internalLinks) {
      const targetStatus = statusByUrl.get(link.href);
      if (!unreadable.has(link.href) && (targetStatus === undefined || targetStatus >= 400)) {
        findings.push(
          makeFinding({
            crawlId,
            category: 'broken-internal-link',
            severity: 'high',
            url: page.finalUrl,
            evidence: { href: link.href, anchor: link.anchor, status: targetStatus ?? null },
            detail: link.href,
          }),
        );
      }
    }

    for (const block of page.jsonLd) {
      if (block.parseError) {
        findings.push(
          makeFinding({
            crawlId,
            category: 'invalid-jsonld',
            severity: 'high',
            url: page.finalUrl,
            evidence: { error: block.parseError, raw: block.raw.slice(0, 200) },
            detail: `parse:${block.parseError}`,
          }),
        );
        continue;
      }
      const issues = validateJsonLdParsed(block.parsed);
      if (issues.length > 0) {
        findings.push(
          makeFinding({
            crawlId,
            category: 'invalid-jsonld',
            severity: 'medium',
            url: page.finalUrl,
            evidence: { issues },
            detail: issues.map((i) => `${i.type}:${i.message}`).join(';'),
          }),
        );
      }
    }
  }

  for (const [title, sameTitle] of titleMap) {
    const urls = [...sameTitle];
    if (urls.length < 2) {
      continue;
    }
    for (const url of urls) {
      findings.push(
        makeFinding({
          crawlId,
          category: 'duplicate-title',
          severity: 'medium',
          url,
          evidence: { title, urls },
          detail: title,
        }),
      );
    }
  }

  for (const finding of checkLocalBusiness(pages)) {
    findings.push(makeFinding({ crawlId, ...finding }));
  }

  return dedupeFindings(findings);
}

export function dedupeFindings(findings: SeoFindingDocument[]): SeoFindingDocument[] {
  const map = new Map<string, SeoFindingDocument>();
  for (const f of findings) {
    map.set(f.fingerprint, f);
  }
  return [...map.values()].sort((a, b) =>
    a.fingerprint.localeCompare(b.fingerprint),
  );
}

export function diffFindings(params: {
  previous: SeoFindingDocument[];
  current: SeoFindingDocument[];
}): {
  merged: SeoFindingDocument[];
  newFindings: SeoFindingDocument[];
  resolvedFindings: SeoFindingDocument[];
} {
  const prevOpen = new Map(
    params.previous
      .filter((f) => f.state === 'open')
      .map((f) => [f.fingerprint, f]),
  );
  const merged: SeoFindingDocument[] = [];
  const newFindings: SeoFindingDocument[] = [];
  const resolvedFindings: SeoFindingDocument[] = [];

  for (const finding of params.current) {
    const prior = prevOpen.get(finding.fingerprint);
    if (prior) {
      merged.push({
        ...finding,
        id: prior.id,
        firstSeenCrawlId: prior.firstSeenCrawlId,
        state: prior.state === 'accepted' ? 'accepted' : 'open',
        resolvedAt: null,
      });
      prevOpen.delete(finding.fingerprint);
    } else {
      merged.push(finding);
      newFindings.push(finding);
    }
  }

  for (const [, prior] of prevOpen) {
    if (prior.state !== 'open') {
      merged.push(prior);
      continue;
    }
    const resolved: SeoFindingDocument = {
      ...prior,
      state: 'fixed',
      resolvedAt: new Date().toISOString(),
    };
    merged.push(resolved);
    resolvedFindings.push(resolved);
  }

  for (const prior of params.previous) {
    if (prior.state !== 'open' && !merged.some((m) => m.fingerprint === prior.fingerprint)) {
      merged.push(prior);
    }
  }

  return { merged, newFindings, resolvedFindings };
}

/** Build status lookup including targets only requested during crawl. */
export function buildStatusMap(pages: PageFacts[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const p of pages) {
    map.set(p.finalUrl, p.status);
    map.set(p.url, p.status);
  }
  return map;
}
