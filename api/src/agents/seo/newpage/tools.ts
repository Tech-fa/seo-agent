import type { PackToolContext, PackToolDefinition } from '../../../core/sdk';
import { SEO_PAGES_COLLECTION } from '../crawl/persist';
import { SEO_RANKINGS_COLLECTION } from '../search-console/types';
import type { PageFactsRow } from '../onpage/types';
import { findGapClusters } from './gaps';
import { intentCheck } from './intent-check';
import type { RankingInputRow } from './types';

function loadRankings(ctx: PackToolContext): RankingInputRow[] {
  const docs = ctx.store.find(SEO_RANKINGS_COLLECTION, {
    filters: [{ path: 'instanceId', op: 'eq', value: ctx.instanceId }],
    limit: 100_000,
  });
  return docs.map((doc) => ({
    page: String(doc.page ?? ''),
    query: String(doc.query ?? ''),
    date: String(doc.date ?? ''),
    impressions: Number(doc.impressions ?? 0),
    position: Number(doc.position ?? 0),
  }));
}

function loadPageFacts(ctx: PackToolContext): PageFactsRow[] {
  const docs = ctx.store.find(SEO_PAGES_COLLECTION, {
    instanceId: ctx.instanceId,
    limit: 5000,
  });
  return docs as unknown as PageFactsRow[];
}

export const newPageTools: PackToolDefinition[] = [
  {
    name: 'newpage_gaps',
    description:
      'Query clusters from Search Console (≥100 impressions in 90 days) where the best page ranks beyond 10 or misses the cluster main terms in title/headings. Impressions come only from stored rankings.',
    readOnly: true,
    shareable: true,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
      },
    },
    handler: async (ctx, input) => {
      const limit = Number((input as { limit?: number }).limit ?? 20);
      const gaps = findGapClusters({
        rankings: loadRankings(ctx),
        pageFacts: loadPageFacts(ctx),
      }).slice(0, limit);
      return { gaps };
    },
  },
  {
    name: 'newpage_intent_check',
    description:
      'Refuse when an existing page already covers the cluster; returns the covering page when blocked.',
    readOnly: true,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        clusterId: { type: 'string' },
        queries: { type: 'array', items: { type: 'string' }, minItems: 1 },
        bestPage: { type: 'string' },
        bestPosition: { type: 'number' },
        impressions: { type: 'number' },
      },
      required: ['queries', 'bestPage', 'bestPosition'],
    },
    handler: async (ctx, input) => {
      const body = input as {
        queries: string[];
        bestPage: string;
        bestPosition: number;
        clusterId?: string;
        impressions?: number;
      };
      const result = intentCheck({
        cluster: {
          queries: body.queries,
          bestPage: body.bestPage,
          bestPosition: body.bestPosition,
        },
        pageFacts: loadPageFacts(ctx),
      });
      return result;
    },
  },
];