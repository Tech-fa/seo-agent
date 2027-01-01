import type { IConnectionsService } from '../../../core/sdk';
import { createGa4Client } from './ga4-client';

const runReport = jest.fn();
jest.mock('googleapis', () => ({
  google: { analyticsdata: () => ({ properties: { runReport } }) },
}));

describe('GA4 event report', () => {
  const client = createGa4Client({
    getClient: async () => ({}),
    request: (fn: () => Promise<unknown>) => fn(),
  } as unknown as IConnectionsService);
  const input = {
    property: 'properties/1',
    startDate: '2026-11-13',
    endDate: '2026-12-10',
  };

  it('asks for the count and the key events of every event', async () => {
    runReport.mockResolvedValue({
      data: {
        rows: [
          {
            dimensionValues: [{ value: 'generate_lead' }],
            metricValues: [{ value: '4' }, { value: '3' }],
          },
        ],
      },
    });
    expect(await client.runEventReport(input)).toEqual([
      { name: 'generate_lead', count: 4, keyEvents: 3 },
    ]);
    expect(runReport).toHaveBeenCalledWith({
      property: 'properties/1',
      requestBody: {
        dateRanges: [{ startDate: '2026-11-13', endDate: '2026-12-10' }],
        dimensions: [{ name: 'eventName' }],
        metrics: [{ name: 'eventCount' }, { name: 'keyEvents' }],
      },
    });
  });

  it('reads an answer without rows as no events', async () => {
    runReport.mockResolvedValue({ data: {} });
    expect(await client.runEventReport(input)).toEqual([]);
  });
});
