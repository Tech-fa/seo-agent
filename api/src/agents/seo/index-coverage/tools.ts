import { ulid } from 'ulid';
import type { PackToolContext, PackToolDefinition } from '../../../core/sdk';
import { SEO_PAGES_COLLECTION } from '../crawl/persist';
import { collectSitemapUrls } from '../crawl/sitemap';
import type { PageFacts } from '../crawl/types';
import {
  canInspectUrl,
  getInspectCountToday,
  recordInspectCall,
} from '../search-console/inspect-quota';
import { createGoogleSearchConsoleClient } from '../search-console/pull';
import { getPullState } from '../search-console/rankings-store';
import {
  MAX_URL_INSPECTIONS_PER_DAY,
  SEO_INDEX_STATE_COLLECTION,
} from '../search-console/types';
import { defaultSearchConsoleIndexingFlow } from './browser-flow';
import { buildCoverageReport } from './coverage-report';
import { decideIndexForUrl } from './decide';
import { pickUrlsToInspect } from './inspect-rotation';
import {
  INDEX_REQUEST_BUDGET_LIMIT,
  SEO_INDEX_COVERAGE_COLLECTION,
} from './types';
import {
  INDEX_REQUEST_BUDGET_KEY,
  runRequestIndexing,
} from './request-indexing';
import { resolveSitemapSeeds, fetchSitemapText } from './sitemap-submit';
import { normalizeComparableUrl } from './url-normalize';

async function resolveProperty(ctx: PackToolContext): Promise<string> {
  const instance = ctx.store.get('instances', ctx.instanceId);
  const settings = instance?.settings as { searchConsoleProperty?: string } | undefined;
  const fromSettings = settings?.searchConsoleProperty;
  if (fromSettings) {
    return fromSettings;
  }
  const state = getPullState(ctx.store, ctx.instanceId);
  if (state.property) {
    return state.property;
  }
  throw new Error('Search Console property is not set for this instance');
}

function loadCrawlPages(store: PackToolContext['store']): PageFacts[] {
  return store.find(SEO_PAGES_COLLECTION, {
    limit: 5000,
  }) as unknown as PageFacts[];
}

function loadInspectionSnapshots(
  store: PackToolContext['store'],
  instanceId: string,
): Array<{ url: string; inspectedAt: string; inspection: unknown }> {
  const rows = store.find(SEO_INDEX_STATE_COLLECTION, { instanceId, limit: 5000 });
  return rows
    .map((row) => ({
      url: String(row.url ?? ''),
      inspectedAt: String(row.inspectedAt ?? ''),
      inspection: row.inspection,
    }))
    .filter((r) => r.url.length > 0 && r.inspectedAt.length > 0);
}

export const indexCoverageTools: PackToolDefinition[] = [
  {
    name: 'index.report',
    description:
      'Build the index coverage report from the latest crawl, sitemaps, and URL Inspection data. Rotates inspections within the daily quota (oldest sitemap URLs first).',
    readOnly: true,
    shareable: true,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {},
    },
    handler: async (ctx) => {
      const seeds = await resolveSitemapSeeds(ctx);
      const sitemapUrls = await collectSitemapUrls(fetchSitemapText, seeds);
      const inspections = loadInspectionSnapshots(ctx.store, ctx.instanceId);
      const quotaLeft = canInspectUrl(ctx.store, ctx.instanceId)
        ? MAX_URL_INSPECTIONS_PER_DAY -
          getInspectCountToday(ctx.store, ctx.instanceId)
        : 0;

      const toInspect = pickUrlsToInspect(sitemapUrls, inspections, quotaLeft);
      let rotated = 0;
      if (ctx.connections && toInspect.length > 0) {
        const siteUrl = await resolveProperty(ctx);
        const client = await createGoogleSearchConsoleClient(ctx.connections);
        for (const url of toInspect) {
          if (!canInspectUrl(ctx.store, ctx.instanceId)) {
            break;
          }
          const inspection = await client.inspectUrl(siteUrl, url);
          recordInspectCall(ctx.store, ctx.instanceId, ctx.workspaceId);
          const inspectedAt = new Date().toISOString();
          const id = Buffer.from(url).toString('base64url');
          ctx.store.put(SEO_INDEX_STATE_COLLECTION, {
            id,
            workspaceId: ctx.workspaceId,
            instanceId: ctx.instanceId,
            url,
            siteUrl,
            inspectedAt,
            inspection,
          });
          inspections.push({ url, inspectedAt, inspection });
          rotated += 1;
        }
      }

      const generatedAt = new Date().toISOString();
      const body = buildCoverageReport({
        instanceId: ctx.instanceId,
        workspaceId: ctx.workspaceId,
        generatedAt,
        sitemapUrls,
        crawlPages: loadCrawlPages(ctx.store),
        inspections,
        inspectionsRotated: rotated,
      });

      const id = ulid();
      const doc = { id, ...body };
      ctx.store.put(SEO_INDEX_COVERAGE_COLLECTION, doc);
      return doc;
    },
  },
  {
    name: 'index.decide',
    description:
      'Record an index or exclude decision for a URL that is in sitemap but not indexed. Exclude creates a recommendation finding.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        url: { type: 'string', minLength: 1 },
        decision: { type: 'string', enum: ['index', 'exclude'] },
        reason: { type: 'string', minLength: 1 },
      },
      required: ['url', 'decision', 'reason'],
    },
    handler: async (ctx, input) => {
      const params = input as {
        url: string;
        decision: 'index' | 'exclude';
        reason?: string;
      };
      return decideIndexForUrl(
        ctx.store,
        ctx.instanceId,
        ctx.workspaceId,
        params,
      );
    },
  },
  {
    name: 'index.request',
    description:
      'Request indexing in Search Console for a URL decided index, within the daily seo.indexRequest budget. Starts a 7-day re-inspection follow-up.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        url: { type: 'string', minLength: 1 },
      },
      required: ['url'],
    },
    handler: async (ctx, input) => {
      const url = String((input as { url: string }).url);
      if (!ctx.instances || !ctx.services?.browser) {
        return {
          ok: false,
          code: 'not_eligible',
          message: 'Browser and instance services are required.',
        };
      }
      const report = ctx.store.find(SEO_INDEX_COVERAGE_COLLECTION, {
        instanceId: ctx.instanceId,
        sort: [{ path: 'generatedAt', direction: 'desc' }],
        limit: 1,
      })[0] as { sitemapUrls?: string[] } | undefined;
      const sitemapUrls = report?.sitemapUrls ?? [];
      const propertyUrl = await resolveProperty(ctx);
      const siteUrl = propertyUrl;

      const inspectUrl = async (target: string) => {
        if (!ctx.connections) {
          return {
            inspectedAt: new Date().toISOString(),
            inspection: {},
            refused: true,
          };
        }
        if (!canInspectUrl(ctx.store, ctx.instanceId)) {
          return {
            inspectedAt: new Date().toISOString(),
            inspection: {},
            refused: true,
          };
        }
        const client = await createGoogleSearchConsoleClient(ctx.connections);
        const inspection = await client.inspectUrl(siteUrl, target);
        recordInspectCall(ctx.store, ctx.instanceId, ctx.workspaceId);
        const inspectedAt = new Date().toISOString();
        const id = Buffer.from(normalizeComparableUrl(target) ?? target).toString(
          'base64url',
        );
        ctx.store.put(SEO_INDEX_STATE_COLLECTION, {
          id,
          workspaceId: ctx.workspaceId,
          instanceId: ctx.instanceId,
          url: target,
          siteUrl,
          inspectedAt,
          inspection,
        });
        return { inspectedAt, inspection };
      };

      return runRequestIndexing({
        store: ctx.store,
        instances: ctx.instances,
        instanceId: ctx.instanceId,
        workspaceId: ctx.workspaceId,
        url,
        sitemapUrls,
        propertyUrl,
        browser: ctx.services.browser,
        browserFlow: defaultSearchConsoleIndexingFlow,
        inspectUrl,
      });
    },
  },
];

export { INDEX_REQUEST_BUDGET_KEY, INDEX_REQUEST_BUDGET_LIMIT };