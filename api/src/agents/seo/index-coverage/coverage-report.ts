import type { PageFacts } from '../crawl/types';
import {
  googleCoverageState,
  isGoogleSoft404,
  isIndexedByGoogle,
} from './inspection';
import { isThinNotFound200 } from './soft-404';
import type {
  CoverageUrlEntry,
  IndexCoverageReport,
  ParameterDuplicateGroup,
} from './types';
import {
  normalizeComparableUrl,
  parameterSignature,
  pathnameKey,
} from './url-normalize';

export interface InspectionSnapshot {
  url: string;
  inspectedAt: string;
  inspection: unknown;
}

export interface BuildCoverageReportInput {
  instanceId: string;
  workspaceId: string;
  generatedAt: string;
  sitemapUrls: string[];
  crawlPages: PageFacts[];
  inspections: InspectionSnapshot[];
  inspectionsRotated?: number;
}

function pageByUrl(pages: PageFacts[]): Map<string, PageFacts> {
  const map = new Map<string, PageFacts>();
  for (const page of pages) {
    const key = normalizeComparableUrl(page.finalUrl ?? page.url);
    if (key) {
      map.set(key, page);
    }
  }
  return map;
}

/** The latest inspection of each URL. */
export function inspectionByUrl(
  inspections: InspectionSnapshot[],
): Map<string, InspectionSnapshot> {
  const map = new Map<string, InspectionSnapshot>();
  for (const row of inspections) {
    const key = normalizeComparableUrl(row.url);
    if (!key) {
      continue;
    }
    const existing = map.get(key);
    if (
      !existing ||
      new Date(row.inspectedAt).getTime() >
        new Date(existing.inspectedAt).getTime()
    ) {
      map.set(key, row);
    }
  }
  return map;
}

function findParameterDuplicates(urls: string[]): ParameterDuplicateGroup[] {
  const byPath = new Map<string, Set<string>>();
  for (const url of urls) {
    const path = pathnameKey(url);
    if (!path) {
      continue;
    }
    const set = byPath.get(path) ?? new Set<string>();
    set.add(url);
    byPath.set(path, set);
  }

  const out: ParameterDuplicateGroup[] = [];
  for (const [pathname, members] of byPath) {
    if (members.size < 2) {
      continue;
    }
    const signatures = new Set<string>();
    for (const url of members) {
      const sig = parameterSignature(url);
      if (sig) {
        signatures.add(sig);
      }
    }
    if (signatures.size < 2) {
      continue;
    }
    const list = [...members].sort();
    out.push({
      pathname,
      urls: list,
      evidence: { signatures: [...signatures], reason: 'parameter_variants' },
    });
  }
  return out.sort((a, b) => a.pathname.localeCompare(b.pathname));
}

export function buildCoverageReport(
  input: BuildCoverageReportInput,
): Omit<IndexCoverageReport, 'id'> {
  const sitemapSet = new Set<string>();
  for (const url of input.sitemapUrls) {
    const n = normalizeComparableUrl(url);
    if (n) {
      sitemapSet.add(n);
    }
  }

  const pages = pageByUrl(input.crawlPages);
  const crawledSet = new Set(pages.keys());
  const inspected = inspectionByUrl(input.inspections);

  const sitemapNotIndexed: CoverageUrlEntry[] = [];
  for (const url of [...sitemapSet].sort()) {
    const snap = inspected.get(url);
    const indexed = snap ? isIndexedByGoogle(snap.inspection) : false;
    if (indexed) {
      continue;
    }
    sitemapNotIndexed.push({
      url,
      evidence: {
        source: 'sitemap_and_inspection',
        coverageState: snap
          ? googleCoverageState(snap.inspection)
          : 'not_inspected',
        inspectedAt: snap?.inspectedAt ?? null,
        inspection: snap?.inspection ?? null,
      },
    });
  }

  const indexedNotInSitemap: CoverageUrlEntry[] = [];
  for (const [url, snap] of inspected) {
    if (!isIndexedByGoogle(snap.inspection)) {
      continue;
    }
    if (sitemapSet.has(url)) {
      continue;
    }
    indexedNotInSitemap.push({
      url,
      evidence: {
        source: 'inspection',
        coverageState: googleCoverageState(snap.inspection),
        inspectedAt: snap.inspectedAt,
      },
    });
  }
  indexedNotInSitemap.sort((a, b) => a.url.localeCompare(b.url));

  const orphans: CoverageUrlEntry[] = [];
  for (const url of [...crawledSet].sort()) {
    if (sitemapSet.has(url)) {
      continue;
    }
    const page = pages.get(url);
    orphans.push({
      url,
      evidence: {
        source: 'crawl',
        status: page?.status ?? null,
        discoveredVia: 'internal_links',
      },
    });
  }

  const soft404s: CoverageUrlEntry[] = [];
  const softSeen = new Set<string>();
  for (const [url, snap] of inspected) {
    if (!isGoogleSoft404(snap.inspection)) {
      continue;
    }
    softSeen.add(url);
    soft404s.push({
      url,
      evidence: {
        source: 'google_inspection',
        coverageState: googleCoverageState(snap.inspection),
        inspectedAt: snap.inspectedAt,
      },
    });
  }
  for (const [url, page] of pages) {
    if (softSeen.has(url)) {
      continue;
    }
    if (!isThinNotFound200(page)) {
      continue;
    }
    soft404s.push({
      url,
      evidence: {
        source: 'crawl_thin_not_found_200',
        status: page.status,
        title: page.title,
        h1: page.h1s[0] ?? null,
      },
    });
  }
  soft404s.sort((a, b) => a.url.localeCompare(b.url));

  const duplicateUrls = [...crawledSet, ...sitemapSet];
  const parameterDuplicates = findParameterDuplicates(duplicateUrls);

  return {
    instanceId: input.instanceId,
    workspaceId: input.workspaceId,
    generatedAt: input.generatedAt,
    sitemapUrls: [...sitemapSet].sort(),
    sitemapNotIndexed,
    indexedNotInSitemap,
    orphans,
    soft404s,
    parameterDuplicates,
    inspectionsRotated: input.inspectionsRotated ?? 0,
  };
}