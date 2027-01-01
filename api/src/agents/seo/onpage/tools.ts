import type { PackToolContext, PackToolDefinition } from '../../../core/sdk';
import { SEO_ANALYTICS_COLLECTION } from '../analytics/types';
import { LANDING_PAGE_NOT_SET } from '../experience/path-normalize';
import { getLeadTracking, shownKeyEvents } from '../lead-tracking/store';
import { SEO_PAGES_COLLECTION } from '../crawl/persist';
import {
  findPageRows,
  findQueryRows,
  lastDays,
  totalsSource,
  type StoredRow,
} from '../search-console/totals';
import {
  buildOnpageReview,
  computeCtrGap,
  findCannibalizationPairs,
  findLinkCandidates,
  normalizePageUrl,
  rankImportantUrls,
} from './evidence';
import { ONPAGE_WINDOW_DAYS, type SeoRankingRow } from './types';

function loadRankingRows(ctx: PackToolContext): SeoRankingRow[] {
  return toRankingRows(findQueryRows(ctx.store, ctx.instanceId, lastDays(ONPAGE_WINDOW_DAYS)));
}

/** Hidden queries included, so for work about pages and not about queries. */
function loadPageTotals(ctx: PackToolContext): SeoRankingRow[] {
  const range = lastDays(ONPAGE_WINDOW_DAYS);
  const source = totalsSource(ctx.store, ctx.instanceId, range.start);
  return toRankingRows(findPageRows(ctx.store, ctx.instanceId, range, source));
}

function toRankingRows(docs: StoredRow[]): SeoRankingRow[] {
  return docs.map((doc) => ({
    page: String(doc.page ?? ''),
    query: String(doc.query ?? ''),
    date: String(doc.date ?? ''),
    clicks: Number(doc.clicks ?? 0),
    impressions: Number(doc.impressions ?? 0),
    ctr: Number(doc.ctr ?? 0),
    position: Number(doc.position ?? 0),
  }));
}

function loadAnalyticsRows(ctx: PackToolContext) {
  const docs = ctx.store.find(SEO_ANALYTICS_COLLECTION, {
    filters: [
      { path: 'instanceId', op: 'eq', value: ctx.instanceId },
      { path: 'path', op: 'neq', value: LANDING_PAGE_NOT_SET },
    ],
    limit: 100_000,
  });
  return docs.map((doc) => ({
    path: String(doc.path ?? ''),
    keyEventsOrganic: Number(doc.keyEventsOrganic ?? 0),
  }));
}

function loadPageFacts(ctx: PackToolContext) {
  const docs = ctx.store.find(SEO_PAGES_COLLECTION, { limit: 5000 });
  return docs as unknown as import('./types').PageFactsRow[];
}

function findPageByUrl(pages: import('./types').PageFactsRow[], url: string) {
  const target = normalizePageUrl(url);
  return pages.find((p) => normalizePageUrl(p.finalUrl) === target);
}

export const onpageTools: PackToolDefinition[] = [
  {
    name: 'onpage_important_urls',
    description:
      'List important URLs from the last 28 days ranked by clicks, impressions and key events. Key events of "not measured" mean the site does not record its leads: it is not a zero.',
    readOnly: true,
    shareable: true,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
      },
    },
    handler: async (ctx, input) => {
      const limit = Number((input as { limit?: number }).limit ?? 20);
      const urls = rankImportantUrls(loadPageTotals(ctx), loadAnalyticsRows(ctx)).slice(
        0,
        limit,
      );
      const { status, message } = getLeadTracking(ctx.store, ctx.instanceId);
      return {
        keyEventTracking: { status, message },
        urls: urls.map((row) => ({
          ...row,
          keyEvents: shownKeyEvents(row.keyEvents, status),
        })),
      };
    },
  },
  {
    name: 'onpage_review',
    description:
      'Review title, meta description, H1, headings, internal links and JSON-LD types for a URL.',
    readOnly: true,
    shareable: true,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: { url: { type: 'string' } },
      required: ['url'],
    },
    handler: async (ctx, input) => {
      const url = String((input as { url: string }).url);
      const pages = loadPageFacts(ctx);
      const review = buildOnpageReview(url, findPageByUrl(pages, url));
      return { ...review, evidence: true };
    },
  },
  {
    name: 'onpage_ctr_gap',
    description:
      'Compare CTR on main queries to the site median for the same position band; flags weak rows with at least 200 impressions in 28 days.',
    readOnly: true,
    shareable: true,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: { url: { type: 'string' } },
      required: ['url'],
    },
    handler: async (ctx, input) => {
      const url = String((input as { url: string }).url);
      const gap = computeCtrGap(url, loadRankingRows(ctx));
      return { ...gap, evidence: true };
    },
  },
  {
    name: 'onpage_link_candidates',
    description:
      'Up to three strong pages that do not already link to the target, matched by shared queries and headings.',
    readOnly: true,
    shareable: true,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: { target: { type: 'string' } },
      required: ['target'],
    },
    handler: async (ctx, input) => {
      const target = String((input as { target: string }).target);
      const rankings = loadRankingRows(ctx);
      const pages = loadPageFacts(ctx);
      const candidates = findLinkCandidates(target, rankings, pages);
      return {
        target: normalizePageUrl(target),
        candidates,
        evidence: true,
      };
    },
  },
  {
    name: 'onpage_cannibalization',
    description:
      'Find query pairs where two URLs each have at least 50 impressions and alternated as the best page on at least 5 days in 28 days.',
    readOnly: true,
    shareable: true,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {},
    },
    handler: async (ctx) => {
      const pairs = findCannibalizationPairs(loadRankingRows(ctx));
      return { pairs, evidence: true };
    },
  },
];