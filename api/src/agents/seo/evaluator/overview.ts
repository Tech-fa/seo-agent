import type { PackSeedView } from '../../../core/sdk';

export const SEO_OVERVIEW_VIEW_SLUG = 'overview';

export const seoOverviewSeedView: PackSeedView = {
  slug: SEO_OVERVIEW_VIEW_SLUG,
  title: 'SEO overview',
  seedVersion: 2,
  body: {
    widgets: [
      {
        type: 'line',
        title: 'Clicks per day',
        query: {
          collection: 'seo_site_totals',
          groupBy: 'date',
          metrics: [{ op: 'sum', field: 'clicks', as: 'clicks' }],
          sort: [{ path: 'date', direction: 'asc' }],
          limit: 5000,
        },
        options: {
          markers: { collection: 'changes', dateField: 'recordedAt' },
        },
      },
      {
        type: 'line',
        title: 'Impressions per day',
        query: {
          collection: 'seo_site_totals',
          groupBy: 'date',
          metrics: [{ op: 'sum', field: 'impressions', as: 'impressions' }],
          sort: [{ path: 'date', direction: 'asc' }],
          limit: 5000,
        },
        options: {
          markers: { collection: 'changes', dateField: 'recordedAt' },
        },
      },
      {
        type: 'line',
        title: 'Weighted position per day',
        query: {
          collection: 'seo_site_totals',
          groupBy: 'date',
          metrics: [
            {
              op: 'weightedAvg',
              field: 'position',
              weightField: 'impressions',
              as: 'position',
            },
          ],
          sort: [{ path: 'date', direction: 'asc' }],
          limit: 5000,
        },
        options: {
          markers: { collection: 'changes', dateField: 'recordedAt' },
        },
      },
      {
        type: 'line',
        title: 'Key events per day',
        query: {
          collection: 'seo_analytics',
          groupBy: 'date',
          metrics: [{ op: 'sum', field: 'keyEventsTotal', as: 'keyEvents' }],
          sort: [{ path: 'date', direction: 'asc' }],
          limit: 5000,
        },
        options: {
          markers: { collection: 'changes', dateField: 'recordedAt' },
        },
      },
    ],
  },
};

export function overviewWidgetQueries(view: PackSeedView): unknown[] {
  const body = view.body as { widgets?: Array<{ query?: unknown }> };
  return (body.widgets ?? [])
    .map((w) => w.query)
    .filter((q) => Boolean(q));
}

export function changeMarkerDates(
  store: import('../../../core/sdk').IStoreService,
  instanceId: string,
): string[] {
  const rows = store
    .find('changes', {
      instanceId,
      sort: [{ path: 'recordedAt', direction: 'asc' }],
      limit: 5000,
    })
    .filter((row) => row.pushed === true);
  return rows
    .map((row) => String(row.recordedAt ?? '').slice(0, 10))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
}