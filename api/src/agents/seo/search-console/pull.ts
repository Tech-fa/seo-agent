import type {
  IConnectionsService,
  IStoreService,
} from '../../../core/sdk';
import { computeDataThrough } from './dates';
import { pullWindow, storeRankingRows } from './rankings-store';
import { storeTotals, totalsStartDate } from './totals';
import type {
  SearchAnalyticsQueryRequest,
  SearchAnalyticsRow,
  SearchConsoleClient,
  SeoRankingRow,
} from './types';
import {
  DATA_LAG_DAYS,
  FIRST_RUN_MONTHS,
  SCROLL_ROW_LIMIT,
} from './types';

export function mapAnalyticsRows(rows: SearchAnalyticsRow[]): SeoRankingRow[] {
  return rows.map((row) => {
    const [page, query, date] = row.keys;
    return {
      page,
      query,
      date,
      clicks: row.clicks,
      impressions: row.impressions,
      ctr: row.ctr,
      position: row.position,
    };
  });
}

async function queryAll(
  client: SearchConsoleClient,
  request: Pick<SearchAnalyticsQueryRequest, 'siteUrl' | 'startDate' | 'endDate' | 'dimensions'>,
): Promise<SearchAnalyticsRow[]> {
  let all: SearchAnalyticsRow[] = [];
  for (;;) {
    const page = await client.querySearchAnalytics({
      ...request,
      startRow: all.length,
      rowLimit: SCROLL_ROW_LIMIT,
    });
    all = all.concat(page);
    if (page.length < SCROLL_ROW_LIMIT) {
      return all;
    }
  }
}

export async function pullSearchAnalytics(
  client: SearchConsoleClient,
  store: IStoreService,
  input: {
    instanceId: string;
    workspaceId: string;
    siteUrl: string;
    now?: Date;
  },
): Promise<{ rowCount: number; dataThrough: string }> {
  const now = input.now ?? new Date();
  const dataThrough = computeDataThrough(now);
  const { startDate, isFirstRun } = pullWindow(
    store,
    input.instanceId,
    input.siteUrl,
    now,
    FIRST_RUN_MONTHS,
  );
  const endDate = dataThrough;

  const { siteUrl, instanceId, workspaceId } = input;
  const allRows = mapAnalyticsRows(await queryAll(client, { siteUrl, startDate, endDate }));
  const totals = {
    siteUrl,
    startDate: totalsStartDate(store, instanceId, siteUrl, now),
    endDate,
  };
  const pageRows = await queryAll(client, { ...totals, dimensions: ['page', 'date'] });
  const siteRows = await queryAll(client, { ...totals, dimensions: ['date'] });

  const settings = store.get('instances', instanceId)?.settings as
    | { searchConsoleProperty?: string }
    | undefined;
  // An empty setting names no other property: the next pull matches one again.
  if (settings?.searchConsoleProperty && settings.searchConsoleProperty !== siteUrl) {
    throw new Error('The Search Console property was changed during the pull');
  }
  // All or nothing, so the totals and the query rows always cover the same days.
  store.transaction((tx) => {
    storeRankingRows(tx, {
      instanceId,
      workspaceId,
      property: siteUrl,
      dataThrough,
      isFirstRun,
      rows: allRows,
    });
    storeTotals(tx, {
      instanceId,
      workspaceId,
      property: siteUrl,
      startDate: totals.startDate,
      pageRows,
      siteRows,
    });
  });
  return { rowCount: allRows.length, dataThrough };
}

const REQUEST_TIMEOUT_MS = 120_000;

export function createGoogleSearchConsoleClient(
  connections: IConnectionsService,
): Promise<SearchConsoleClient> {
  return createClientFromConnections(connections);
}

async function createClientFromConnections(
  connections: IConnectionsService,
): Promise<SearchConsoleClient> {
  const { google } = await import('googleapis');
  const auth = await connections.getClient('google', [
    'https://www.googleapis.com/auth/webmasters',
  ]);
  const searchconsole = google.searchconsole({
    version: 'v1',
    auth,
    // Without a limit, one request that hangs would hold up every later job.
    timeout: REQUEST_TIMEOUT_MS,
  });

  return {
    async listSites() {
      const res = await connections.request(() => searchconsole.sites.list());
      const entries = res.data.siteEntry ?? [];
      return entries
        .map((e) => e.siteUrl)
        .filter((u): u is string => typeof u === 'string');
    },
    async querySearchAnalytics(request) {
      const res = await connections.request(() =>
        searchconsole.searchanalytics.query({
          siteUrl: request.siteUrl,
          requestBody: {
            startDate: request.startDate,
            endDate: request.endDate,
            dimensions: request.dimensions ?? ['page', 'query', 'date'],
            searchType: request.searchType ?? 'web',
            rowLimit: request.rowLimit,
            startRow: request.startRow,
            ...(request.searchAppearance
              ? {
                  dimensionFilterGroups: [
                    {
                      filters: [
                        {
                          dimension: 'searchAppearance',
                          operator: 'equals',
                          expression: request.searchAppearance,
                        },
                      ],
                    },
                  ],
                }
              : {}),
          },
        }),
      );
      const rows = res.data.rows ?? [];
      return rows.map((row) => ({
        keys: (row.keys ?? []).map(String),
        clicks: row.clicks ?? 0,
        impressions: row.impressions ?? 0,
        ctr: row.ctr ?? 0,
        position: row.position ?? 0,
      }));
    },
    async listSitemaps(siteUrl) {
      return connections.request(() =>
        searchconsole.sitemaps.list({ siteUrl }),
      );
    },
    async submitSitemap(siteUrl, feedpath) {
      return connections.request(() =>
        searchconsole.sitemaps.submit({ siteUrl, feedpath }),
      );
    },
    async inspectUrl(siteUrl, inspectionUrl) {
      return connections.request(() =>
        searchconsole.urlInspection.index.inspect({
          requestBody: {
            inspectionUrl,
            siteUrl,
          },
        }),
      );
    },
  };
}

export { DATA_LAG_DAYS };