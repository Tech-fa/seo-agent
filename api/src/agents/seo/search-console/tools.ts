import type {
  JsonPathFilter,
  PackToolContext,
  PackToolDefinition,
} from '../../../core/sdk';
import {
  canInspectUrl,
  recordInspectCall,
} from './inspect-quota';
import { createGoogleSearchConsoleClient } from './pull';
import { getPullState } from './rankings-store';
import {
  MAX_URL_INSPECTIONS_PER_DAY,
  SEO_INDEX_STATE_COLLECTION,
  SEO_RANKINGS_COLLECTION,
} from './types';

function requireConnections(ctx: PackToolContext) {
  if (!ctx.connections) {
    throw new Error('Google connection is not available');
  }
  return ctx.connections;
}

async function resolveProperty(
  ctx: PackToolContext,
): Promise<string> {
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

export const searchConsoleTools: PackToolDefinition[] = [
  {
    name: 'rankings.query',
    description:
      'Aggregate Search Console rankings (clicks, impressions, CTR, position) for a page and/or query in a date range. Results include data freshness.',
    readOnly: true,
    shareable: true,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        page: { type: 'string' },
        query: { type: 'string' },
        startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
        endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      },
      required: ['startDate', 'endDate'],
    },
    handler: async (ctx, input) => {
      const params = input as {
        page?: string;
        query?: string;
        startDate: string;
        endDate: string;
      };
      const filters: JsonPathFilter[] = [
        { path: 'date', op: 'gte', value: params.startDate },
        { path: 'date', op: 'lte', value: params.endDate },
      ];
      if (params.page) {
        filters.push({ path: 'page', op: 'eq', value: params.page });
      }
      if (params.query) {
        filters.push({ path: 'query', op: 'eq', value: params.query });
      }
      const rows = ctx.store.find(SEO_RANKINGS_COLLECTION, { filters, limit: 5000 });
      let clicks = 0;
      let impressions = 0;
      let weightedPosition = 0;
      for (const row of rows) {
        const c = Number(row.clicks ?? 0);
        const imp = Number(row.impressions ?? 0);
        clicks += c;
        impressions += imp;
        weightedPosition += Number(row.position ?? 0) * imp;
      }
      const ctr = impressions > 0 ? clicks / impressions : 0;
      const position = impressions > 0 ? weightedPosition / impressions : 0;
      const state = getPullState(ctx.store, ctx.instanceId);
      const dataThrough =
        state.dataThrough ??
        (rows[0]?.dataThrough as string | undefined) ??
        null;
      return {
        page: params.page ?? null,
        query: params.query ?? null,
        startDate: params.startDate,
        endDate: params.endDate,
        clicks,
        impressions,
        ctr,
        position,
        rowCount: rows.length,
        dataThrough,
        freshnessNote:
          dataThrough != null
            ? `Search Console data is through ${dataThrough} (typically 2–3 days behind).`
            : 'No Search Console pull state yet.',
      };
    },
  },
  {
    name: 'sitemaps.list',
    description: 'List sitemaps registered in Search Console for this property.',
    readOnly: true,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {},
    },
    handler: async (ctx) => {
      const connections = requireConnections(ctx);
      const siteUrl = await resolveProperty(ctx);
      const client = await createGoogleSearchConsoleClient(connections);
      const data = await client.listSitemaps(siteUrl);
      return { siteUrl, sitemaps: data };
    },
  },
  {
    name: 'sitemaps.submit',
    description: 'Submit a sitemap URL to Search Console for this property.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        feedpath: { type: 'string', minLength: 1 },
      },
      required: ['feedpath'],
    },
    handler: async (ctx, input) => {
      const connections = requireConnections(ctx);
      const siteUrl = await resolveProperty(ctx);
      const feedpath = String((input as { feedpath: string }).feedpath);
      const client = await createGoogleSearchConsoleClient(connections);
      await client.submitSitemap(siteUrl, feedpath);
      return { siteUrl, feedpath, submitted: true };
    },
  },
  {
    name: 'index.inspect',
    description:
      'Inspect a URL index status via the Search Console URL Inspection API (daily quota applies).',
    readOnly: true,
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
      if (!canInspectUrl(ctx.store, ctx.instanceId)) {
        return {
          refused: true,
          code: 'inspect_quota_exceeded',
          limitPerDay: MAX_URL_INSPECTIONS_PER_DAY,
          message: `URL Inspection limit (${MAX_URL_INSPECTIONS_PER_DAY}/day per property) reached.`,
        };
      }
      const connections = requireConnections(ctx);
      const siteUrl = await resolveProperty(ctx);
      const client = await createGoogleSearchConsoleClient(connections);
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
      const state = getPullState(ctx.store, ctx.instanceId);
      return {
        url,
        siteUrl,
        inspectedAt,
        inspection,
        dataThrough: state.dataThrough ?? null,
      };
    },
  },
];