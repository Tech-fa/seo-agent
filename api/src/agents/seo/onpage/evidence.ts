import { typesOf } from '../local-business/schema-types';
import type {
  AnalyticsPathRow,
  CannibalizationPair,
  CtrGapQuery,
  CtrGapResult,
  ImportantUrlRow,
  LinkCandidate,
  OnpageReview,
  PageFactsRow,
  PageQueryAggregate,
  SeoRankingRow,
} from './types';
import {
  MAX_LINK_CANDIDATES,
  MIN_ALTERNATING_DAYS_CANNIBAL,
  MIN_IMPRESSIONS_CANNIBAL,
  MIN_IMPRESSIONS_FOR_WEAK,
  ONPAGE_WINDOW_DAYS,
  WEAK_CTR_RATIO,
} from './types';
import { median, positionBand } from './position-bands';

function parseDay(date: string): number {
  return Date.parse(date.length === 10 ? `${date}T00:00:00Z` : date);
}

export function normalizePageUrl(url: string): string {
  const trimmed = url.trim();
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    try {
      const u = new URL(trimmed);
      return `${u.origin}${u.pathname === '' ? '/' : u.pathname}`;
    } catch {
      return trimmed;
    }
  }
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

/** Join key for rankings (full URL) and GA4 paths (pathname). */
export function pageRankKey(urlOrPath: string): string {
  if (urlOrPath.startsWith('http://') || urlOrPath.startsWith('https://')) {
    try {
      return new URL(urlOrPath).pathname || '/';
    } catch {
      return normalizePageUrl(urlOrPath);
    }
  }
  return normalizePageUrl(urlOrPath);
}

export function inLastNDays(date: string, now: Date, days: number): boolean {
  const cutoff = now.getTime() - days * 86_400_000;
  return parseDay(date) >= cutoff && parseDay(date) <= now.getTime();
}

export function aggregatePageQueries(
  rows: SeoRankingRow[],
  now = new Date(),
  windowDays = ONPAGE_WINDOW_DAYS,
): PageQueryAggregate[] {
  const map = new Map<string, PageQueryAggregate>();
  for (const row of rows) {
    if (!inLastNDays(row.date, now, windowDays)) {
      continue;
    }
    const key = `${row.page}\0${row.query}`;
    const prev = map.get(key);
    const clicks = row.clicks + (prev?.clicks ?? 0);
    const impressions = row.impressions + (prev?.impressions ?? 0);
    const weightedPos =
      (prev?.position ?? 0) * (prev?.impressions ?? 0) +
      row.position * row.impressions;
    map.set(key, {
      page: row.page,
      query: row.query,
      clicks,
      impressions,
      ctr: impressions > 0 ? clicks / impressions : 0,
      position: impressions > 0 ? weightedPos / impressions : row.position,
    });
  }
  return [...map.values()];
}

export function bandMedianCtrByBand(
  aggregates: PageQueryAggregate[],
): Map<number, number> {
  const byBand = new Map<number, number[]>();
  for (const row of aggregates) {
    if (row.impressions < 1) {
      continue;
    }
    const band = positionBand(row.position);
    const list = byBand.get(band) ?? [];
    list.push(row.ctr);
    byBand.set(band, list);
  }
  const medians = new Map<number, number>();
  for (const [band, ctrs] of byBand) {
    medians.set(band, median(ctrs));
  }
  return medians;
}

export function isWeakCtr(
  ctr: number,
  bandMedian: number,
  impressions: number,
): boolean {
  if (impressions < MIN_IMPRESSIONS_FOR_WEAK) {
    return false;
  }
  if (bandMedian <= 0) {
    return false;
  }
  return ctr < bandMedian * WEAK_CTR_RATIO;
}

export function rankImportantUrls(
  rankingRows: SeoRankingRow[],
  analytics: AnalyticsPathRow[],
  now = new Date(),
): ImportantUrlRow[] {
  const clicksByPage = new Map<string, { clicks: number; impressions: number; url: string }>();
  for (const row of rankingRows) {
    if (!inLastNDays(row.date, now, ONPAGE_WINDOW_DAYS)) {
      continue;
    }
    const url = normalizePageUrl(row.page);
    const key = pageRankKey(row.page);
    const prev = clicksByPage.get(key) ?? { clicks: 0, impressions: 0, url };
    clicksByPage.set(key, {
      url: prev.url || url,
      clicks: prev.clicks + row.clicks,
      impressions: prev.impressions + row.impressions,
    });
  }
  const keyEventsByPath = new Map<string, number>();
  for (const row of analytics) {
    const key = pageRankKey(row.path);
    keyEventsByPath.set(
      key,
      (keyEventsByPath.get(key) ?? 0) + row.keyEventsOrganic,
    );
  }
  const keys = new Set([...clicksByPage.keys(), ...keyEventsByPath.keys()]);
  const ranked: ImportantUrlRow[] = [...keys].map((key) => ({
    url: clicksByPage.get(key)?.url ?? key,
    clicks: clicksByPage.get(key)?.clicks ?? 0,
    impressions: clicksByPage.get(key)?.impressions ?? 0,
    keyEvents: keyEventsByPath.get(key) ?? 0,
  }));
  ranked.sort((a, b) => {
    if (b.clicks !== a.clicks) {
      return b.clicks - a.clicks;
    }
    if (b.impressions !== a.impressions) {
      return b.impressions - a.impressions;
    }
    return b.keyEvents - a.keyEvents;
  });
  return ranked;
}

export function computeCtrGap(
  url: string,
  rankingRows: SeoRankingRow[],
  now = new Date(),
): CtrGapResult {
  const normalized = normalizePageUrl(url);
  const aggregates = aggregatePageQueries(rankingRows, now);
  const siteMedians = bandMedianCtrByBand(
    aggregates.filter((r) => normalizePageUrl(r.page) !== normalized),
  );
  const pageRows = aggregates.filter(
    (r) => normalizePageUrl(r.page) === normalized,
  );
  let impressions28d = 0;
  const queries = pageRows
    .map((row) => {
      impressions28d += row.impressions;
      const band = positionBand(row.position);
      const bandMedianCtr = siteMedians.get(band) ?? 0;
      return {
        query: row.query,
        clicks: row.clicks,
        impressions: row.impressions,
        ctr: row.ctr,
        position: row.position,
        band,
        bandMedianCtr,
        weak: isWeakCtr(row.ctr, bandMedianCtr, row.impressions),
      };
    })
    .sort((a, b) => b.impressions - a.impressions);
  const weakTitleOrMeta = queries.some((q) => q.weak);
  return {
    url: normalized,
    impressions28d,
    queries,
    weakTitleOrMeta,
  };
}

function pageLinksTo(page: PageFactsRow, targetUrl: string): boolean {
  const targetPath = pageRankKey(targetUrl);
  for (const link of page.internalLinks) {
    if (pageRankKey(link.href) === targetPath) {
      return true;
    }
  }
  return false;
}

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 2),
  );
}

function sharedHeadingTokens(a: string[], b: string[]): string[] {
  const bt = new Set(b.map((h) => h.toLowerCase().trim()));
  return a.filter((h) => bt.has(h.toLowerCase().trim()));
}

export function findLinkCandidates(
  targetUrl: string,
  rankingRows: SeoRankingRow[],
  pages: PageFactsRow[],
  now = new Date(),
): LinkCandidate[] {
  const target = normalizePageUrl(targetUrl);
  const targetQueries = new Set(
    aggregatePageQueries(rankingRows, now)
      .filter((r) => normalizePageUrl(r.page) === target)
      .map((r) => r.query),
  );
  const targetPage = pages.find((p) => normalizePageUrl(p.finalUrl) === target);
  const targetHeadings = targetPage?.headings ?? [];

  const strengthByPage = new Map<string, { clicks: number; impressions: number }>();
  for (const row of aggregatePageQueries(rankingRows, now)) {
    const page = normalizePageUrl(row.page);
    if (page === target) {
      continue;
    }
    const prev = strengthByPage.get(page) ?? { clicks: 0, impressions: 0 };
    strengthByPage.set(page, {
      clicks: prev.clicks + row.clicks,
      impressions: prev.impressions + row.impressions,
    });
  }

  const candidates: LinkCandidate[] = [];
  for (const page of pages) {
    const sourceUrl = normalizePageUrl(page.finalUrl);
    if (sourceUrl === target || pageLinksTo(page, target)) {
      continue;
    }
    const strength = strengthByPage.get(sourceUrl);
    if (!strength || strength.impressions < 1) {
      continue;
    }
    const sourceQueries = aggregatePageQueries(rankingRows, now)
      .filter((r) => normalizePageUrl(r.page) === sourceUrl)
      .map((r) => r.query);
    const sharedQueries = sourceQueries.filter((q) => targetQueries.has(q));
    const sharedHeadings = sharedHeadingTokens(page.headings, targetHeadings);
    if (sharedQueries.length === 0 && sharedHeadings.length === 0) {
      continue;
    }
    candidates.push({
      url: sourceUrl,
      clicks: strength.clicks,
      impressions: strength.impressions,
      sharedQueries,
      sharedHeadings,
    });
  }

  candidates.sort((a, b) => {
    if (b.clicks !== a.clicks) {
      return b.clicks - a.clicks;
    }
    return b.impressions - a.impressions;
  });
  return candidates.slice(0, MAX_LINK_CANDIDATES);
}

function bestPageOnDay(
  rows: SeoRankingRow[],
  query: string,
  day: string,
): string | null {
  let best: { page: string; position: number } | null = null;
  for (const row of rows) {
    if (row.query !== query || row.date !== day) {
      continue;
    }
    if (!best || row.position < best.position) {
      best = { page: normalizePageUrl(row.page), position: row.position };
    }
  }
  return best?.page ?? null;
}

function countAlternatingDays(
  rows: SeoRankingRow[],
  query: string,
  urlA: string,
  urlB: string,
): number {
  const days = [...new Set(rows.filter((r) => r.query === query).map((r) => r.date))].sort();
  let alternations = 0;
  let prevBest: string | null = null;
  for (const day of days) {
    const best = bestPageOnDay(rows, query, day);
    if (best !== urlA && best !== urlB) {
      prevBest = null;
      continue;
    }
    if (prevBest && best !== prevBest) {
      alternations += 1;
    }
    prevBest = best;
  }
  return alternations;
}

export function findCannibalizationPairs(
  rankingRows: SeoRankingRow[],
  now = new Date(),
): CannibalizationPair[] {
  const aggregates = aggregatePageQueries(rankingRows, now);
  const byQuery = new Map<string, PageQueryAggregate[]>();
  for (const row of aggregates) {
    const list = byQuery.get(row.query) ?? [];
    list.push(row);
    byQuery.set(row.query, list);
  }

  const pairs: CannibalizationPair[] = [];
  for (const [query, rows] of byQuery) {
    const strong = rows.filter((r) => r.impressions >= MIN_IMPRESSIONS_CANNIBAL);
    if (strong.length < 2) {
      continue;
    }
    strong.sort((a, b) => b.impressions - a.impressions);
    for (let i = 0; i < strong.length; i += 1) {
      for (let j = i + 1; j < strong.length; j += 1) {
        const urlA = normalizePageUrl(strong[i]!.page);
        const urlB = normalizePageUrl(strong[j]!.page);
        const alternatingDays = countAlternatingDays(
          rankingRows.filter((r) => inLastNDays(r.date, now, ONPAGE_WINDOW_DAYS)),
          query,
          urlA,
          urlB,
        );
        if (alternatingDays < MIN_ALTERNATING_DAYS_CANNIBAL) {
          continue;
        }
        const keep =
          strong[i]!.clicks > strong[j]!.clicks ||
          (strong[i]!.clicks === strong[j]!.clicks &&
            strong[i]!.impressions >= strong[j]!.impressions)
            ? urlA
            : urlB;
        const differentiate = keep === urlA ? urlB : urlA;
        pairs.push({
          query,
          urlA,
          urlB,
          impressionsA: strong[i]!.impressions,
          impressionsB: strong[j]!.impressions,
          alternatingDays,
          keepUrl: keep,
          differentiateUrl: differentiate,
          redirectRecommendation: `Consider consolidating ${differentiate} into ${keep} with a 301 redirect after differentiation (recommendation only).`,
        });
      }
    }
  }
  pairs.sort((a, b) => b.alternatingDays - a.alternatingDays);
  return pairs;
}

export function buildOnpageReview(
  url: string,
  page: PageFactsRow | undefined,
): OnpageReview {
  const jsonLdTypes: string[] = [];
  for (const block of page?.jsonLd ?? []) {
    const top = [block.parsed].flat() as unknown[];
    for (const entry of top.flatMap((node) => [
      node,
      ...[(node as { '@graph'?: unknown } | null)?.['@graph'] ?? []].flat(),
    ])) {
      if (entry && typeof entry === 'object') {
        jsonLdTypes.push(...typesOf(entry as Record<string, unknown>));
      }
    }
  }
  return {
    url: normalizePageUrl(url),
    title: page?.title ?? null,
    description: page?.description ?? null,
    h1: page?.h1s[0] ?? null,
    headings: page?.headings ?? [],
    internalLinks: page?.internalLinks ?? [],
    jsonLdTypes,
  };
}

export function mainQueryTerms(queries: CtrGapQuery[]): string[] {
  const top = queries[0];
  if (!top) {
    return [];
  }
  return top.query
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 2);
}

export function titleKeepsMainQueryTerms(
  title: string,
  queries: CtrGapQuery[],
): boolean {
  const terms = mainQueryTerms(queries);
  if (terms.length === 0) {
    return true;
  }
  const lower = title.toLowerCase();
  return terms.every((term) => lower.includes(term));
}