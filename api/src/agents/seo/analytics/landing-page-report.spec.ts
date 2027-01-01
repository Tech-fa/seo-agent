import type { IConnectionsService } from '../../../core/sdk';
import { createGa4Client } from './ga4-client';

const runReport = jest.fn();
jest.mock('googleapis', () => ({
  google: { analyticsdata: () => ({ properties: { runReport } }) },
}));

const googleRow = (page: string, sessions: number) => ({
  dimensionValues: [{ value: '20261201' }, { value: page }],
  metricValues: [{ value: String(sessions) }, { value: '2' }, { value: '1' }],
});

interface ReportRequest {
  requestBody: Record<string, unknown> & { offset: string; limit: string };
}

describe('GA4 landing page report', () => {
  const client = createGa4Client({
    getClient: async () => ({}),
    request: (fn: () => Promise<unknown>) => fn(),
  } as unknown as IConnectionsService);
  const run = (organicOnly = false) =>
    client.runLandingPageReport({
      property: 'properties/1',
      startDate: '2026-11-01',
      endDate: '2026-12-01',
      organicOnly,
    });
  const requests = () =>
    (runReport.mock.calls as [ReportRequest][]).map(([request]) => request.requestBody);

  beforeEach(() => {
    runReport.mockReset();
  });

  it('reads every page of the answer', async () => {
    const all = ['/a', '/b', '/c', '/d', '/e'].map((page, i) => googleRow(page, i + 1));
    // Google may send fewer rows than asked for: two at a time here.
    runReport.mockImplementation(async ({ requestBody }: ReportRequest) => {
      const from = Number(requestBody.offset);
      return { data: { rows: all.slice(from, from + 2), rowCount: all.length } };
    });

    const rows = await run();

    expect(rows.map((row) => row.landingPagePlusQueryString)).toEqual(['/a', '/b', '/c', '/d', '/e']);
    expect(rows[4]).toEqual({
      date: '2026-12-01',
      landingPagePlusQueryString: '/e',
      sessions: 5,
      engagedSessions: 2,
      keyEvents: 1,
    });
    expect(requests().map((body) => body.offset)).toEqual(['0', '2', '4']);
  });

  it('asks for more rows than the default, in a fixed order', async () => {
    runReport.mockResolvedValue({ data: { rows: [googleRow('/', 1)], rowCount: 1 } });

    await run();

    expect(requests()).toEqual([
      expect.objectContaining({
        limit: '100000',
        orderBys: [
          { dimension: { dimensionName: 'date' }, desc: true },
          { dimension: { dimensionName: 'landingPagePlusQueryString' } },
        ],
      }),
    ]);
  });

  it('filters on organic search only when asked', async () => {
    runReport.mockResolvedValue({ data: {} });

    await run(true);
    await run(false);

    expect(JSON.stringify(requests()[0]!.dimensionFilter)).toContain('Organic Search');
    expect(requests()[1]!.dimensionFilter).toBeUndefined();
  });

  it('reads an answer without rows as no visits', async () => {
    runReport.mockResolvedValue({ data: {} });

    expect(await run()).toEqual([]);
  });

  it('fails when Google announces more rows than it sends, so that nothing is replaced', async () => {
    runReport.mockResolvedValueOnce({ data: { rows: [googleRow('/', 1)], rowCount: 9 } });
    runReport.mockResolvedValueOnce({ data: { rowCount: 9 } });

    await expect(run()).rejects.toThrow('GA4 sent 1 of 9 landing page rows');
  });
});
