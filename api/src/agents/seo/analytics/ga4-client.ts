import type { IConnectionsService } from '../../../core/sdk';
import type { AccountSummaryInput } from './property-match';
import { AI_ASSISTANT_MEDIUM, AI_SOURCE_PATTERN } from './ai-assistants';
import type { AiSourceClient, Ga4Client } from './types';

/** Without a limit GA4 answers with 10,000 rows at most. It allows 250,000. */
const REPORT_PAGE_ROWS = 100_000;

function parseAccountSummaries(data: unknown): AccountSummaryInput[] {
  const root = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  const summaries = (root.accountSummaries ?? []) as unknown[];
  const out: AccountSummaryInput[] = [];
  for (const item of summaries) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const account = item as Record<string, unknown>;
    const accountName = String(account.account ?? '');
    const accountDisplayName = String(account.displayName ?? accountName);
    const props = (account.propertySummaries ?? []) as unknown[];
    for (const p of props) {
      if (!p || typeof p !== 'object') {
        continue;
      }
      const prop = p as Record<string, unknown>;
      out.push({
        account: accountDisplayName,
        displayName: accountDisplayName,
        property: String(prop.property ?? ''),
        propertyDisplayName: String(prop.displayName ?? ''),
        webStreamDefaultUri:
          typeof prop.webStreamDefaultUri === 'string'
            ? prop.webStreamDefaultUri
            : undefined,
      });
    }
  }
  return out;
}

export function createGa4Client(connections: IConnectionsService): Ga4Client & AiSourceClient {
  return {
    async listAccountSummaries() {
      const { google } = await import('googleapis');
      const auth = await connections.getClient('google', [
        'https://www.googleapis.com/auth/analytics.readonly',
      ]);
      const admin = google.analyticsadmin({ version: 'v1beta', auth });
      const res = await connections.request(() =>
        admin.accountSummaries.list({ pageSize: 200 }),
      );
      const base = parseAccountSummaries(res.data);
      const enriched: AccountSummaryInput[] = [];
      for (const row of base) {
        let webStreamDefaultUri = row.webStreamDefaultUri;
        if (!webStreamDefaultUri && row.property) {
          try {
            const streams = await connections.request(
              () => admin.properties.dataStreams.list({ parent: row.property }),
              { maxRetries: 1 },
            );
            const web = streams.data.dataStreams?.find((s) => s.webStreamData);
            webStreamDefaultUri = web?.webStreamData?.defaultUri ?? undefined;
          } catch {
            webStreamDefaultUri = undefined;
          }
        }
        enriched.push({ ...row, webStreamDefaultUri });
      }
      return enriched;
    },

    async runLandingPageReport({ property, startDate, endDate, organicOnly }) {
      const { google } = await import('googleapis');
      const auth = await connections.getClient('google', [
        'https://www.googleapis.com/auth/analytics.readonly',
      ]);
      const data = google.analyticsdata({ version: 'v1beta', auth });
      const dimensionFilter = organicOnly
        ? {
            filter: {
              fieldName: 'sessionDefaultChannelGroup',
              stringFilter: {
                matchType: 'EXACT',
                value: 'Organic Search',
              },
            },
          }
        : undefined;

      const out: Awaited<ReturnType<Ga4Client['runLandingPageReport']>> = [];
      for (;;) {
        const res = await connections.request(() =>
          data.properties.runReport({
            property,
            requestBody: {
              dateRanges: [{ startDate, endDate }],
              dimensions: [
                { name: 'date' },
                { name: 'landingPagePlusQueryString' },
              ],
              metrics: [
                { name: 'sessions' },
                { name: 'engagedSessions' },
                { name: 'keyEvents' },
              ],
              dimensionFilter,
              // A fixed order, so that no row is missed between two pages. Newest
              // days first, because views show the rows that were stored first.
              orderBys: [
                { dimension: { dimensionName: 'date' }, desc: true },
                { dimension: { dimensionName: 'landingPagePlusQueryString' } },
              ],
              limit: String(REPORT_PAGE_ROWS),
              offset: String(out.length),
            },
          }),
        );
        const rows = res.data.rows ?? [];
        for (const { dimensionValues: dims = [], metricValues: metrics = [] } of rows) {
          out.push({
            date: formatGa4Date(dims[0]?.value ?? ''),
            landingPagePlusQueryString: dims[1]?.value ?? '',
            sessions: Number(metrics[0]?.value ?? 0),
            engagedSessions: Number(metrics[1]?.value ?? 0),
            keyEvents: Number(metrics[2]?.value ?? 0),
          });
        }
        if (out.length >= (res.data.rowCount ?? 0)) {
          return out;
        }
        if (rows.length === 0) {
          throw new Error(
            `GA4 sent ${out.length} of ${res.data.rowCount} landing page rows`,
          );
        }
      }
    },

    async runAiSourceReport({ property, startDate, endDate }) {
      const { google } = await import('googleapis');
      const auth = await connections.getClient('google', [
        'https://www.googleapis.com/auth/analytics.readonly',
      ]);
      const data = google.analyticsdata({ version: 'v1beta', auth });
      const out: Awaited<ReturnType<AiSourceClient['runAiSourceReport']>> = [];
      for (;;) {
        const res = await connections.request(() =>
          data.properties.runReport({
            property,
            requestBody: {
              dateRanges: [{ startDate, endDate }],
              dimensions: [
                { name: 'date' },
                { name: 'landingPagePlusQueryString' },
                { name: 'sessionSource' },
                { name: 'sessionMedium' },
              ],
              metrics: [{ name: 'sessions' }, { name: 'keyEvents' }],
              dimensionFilter: {
                orGroup: {
                  expressions: [
                    {
                      filter: {
                        fieldName: 'sessionSource',
                        stringFilter: {
                          matchType: 'PARTIAL_REGEXP',
                          value: AI_SOURCE_PATTERN,
                          caseSensitive: false,
                        },
                      },
                    },
                    {
                      filter: {
                        fieldName: 'sessionMedium',
                        stringFilter: { matchType: 'EXACT', value: AI_ASSISTANT_MEDIUM },
                      },
                    },
                  ],
                },
              },
              // A fixed order, so that no row is missed between two pages.
              orderBys: [
                'date',
                'landingPagePlusQueryString',
                'sessionSource',
                'sessionMedium',
              ].map((dimensionName) => ({ dimension: { dimensionName } })),
              limit: String(REPORT_PAGE_ROWS),
              offset: String(out.length),
            },
          }),
        );
        const rows = res.data.rows ?? [];
        for (const { dimensionValues: dims = [], metricValues: metrics = [] } of rows) {
          out.push({
            date: formatGa4Date(dims[0]?.value ?? ''),
            landingPagePlusQueryString: dims[1]?.value ?? '',
            source: dims[2]?.value ?? '',
            medium: dims[3]?.value ?? '',
            sessions: Number(metrics[0]?.value ?? 0),
            keyEvents: Number(metrics[1]?.value ?? 0),
          });
        }
        if (rows.length === 0 || out.length >= (res.data.rowCount ?? 0)) {
          return out;
        }
      }
    },

    async runEventReport({ property, startDate, endDate }) {
      const { google } = await import('googleapis');
      const auth = await connections.getClient('google', [
        'https://www.googleapis.com/auth/analytics.readonly',
      ]);
      const data = google.analyticsdata({ version: 'v1beta', auth });
      const res = await connections.request(() =>
        data.properties.runReport({
          property,
          requestBody: {
            dateRanges: [{ startDate, endDate }],
            dimensions: [{ name: 'eventName' }],
            metrics: [{ name: 'eventCount' }, { name: 'keyEvents' }],
          },
        }),
      );
      return (res.data.rows ?? []).map((row) => ({
        name: row.dimensionValues?.[0]?.value ?? '',
        count: Number(row.metricValues?.[0]?.value ?? 0),
        keyEvents: Number(row.metricValues?.[1]?.value ?? 0),
      }));
    },
  };
}

function formatGa4Date(raw: string): string {
  if (raw.length === 8) {
    return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
  }
  return raw;
}