import type { PackToolDefinition } from '../../../core/sdk';
import { getLeadTracking, shownKeyEvents } from '../lead-tracking/store';
import { SEO_ANALYTICS_COLLECTION } from './types';

export const analyticsTools: PackToolDefinition[] = [
  {
    name: 'analytics_query',
    description:
      'Query stored GA4 landing-page metrics (organic and total sessions and key events). A key event figure of "not measured" means the site does not record its leads: it is not a zero.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        startDate: { type: 'string' },
        endDate: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 5000, default: 500 },
      },
      additionalProperties: false,
    },
    readOnly: true,
    shareable: true,
    handler: async (ctx, input) => {
      const filters: Array<{
        path: string;
        op: 'eq' | 'gte' | 'lte';
        value: string;
      }> = [];
      if (typeof input.path === 'string') {
        filters.push({ path: 'path', op: 'eq', value: input.path });
      }
      if (typeof input.startDate === 'string') {
        filters.push({ path: 'date', op: 'gte', value: input.startDate });
      }
      if (typeof input.endDate === 'string') {
        filters.push({ path: 'date', op: 'lte', value: input.endDate });
      }
      const limit =
        typeof input.limit === 'number' ? input.limit : 500;
      const rows = ctx.store.find(SEO_ANALYTICS_COLLECTION, {
        instanceId: ctx.instanceId,
        filters,
        sort: [{ path: 'date', direction: 'desc' }],
        limit,
      });
      const { status, message } = getLeadTracking(ctx.store, ctx.instanceId);
      return {
        keyEventTracking: { status, message },
        rows: rows.map((row) => ({
          ...row,
          keyEventsOrganic: shownKeyEvents(
            Number(row.keyEventsOrganic ?? 0),
            status,
          ),
          keyEventsTotal: shownKeyEvents(Number(row.keyEventsTotal ?? 0), status),
        })),
      };
    },
  },
];