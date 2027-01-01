import { createHash } from 'node:crypto';
import type { PackToolContext } from '../../../core/sdk';
import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import { onpageTools } from '../onpage/tools';
import { analyticsRowId } from './analytics-store';
import {
  accountSummariesFixture,
  ga4OrganicRows,
  ga4TotalRows,
} from './fixtures/ga4';
import { pullGa4Analytics } from './pull';
import { rankGa4Properties, suggestGa4Property } from './property-match';
import type { Ga4Client } from './types';
import { SEO_ANALYTICS_COLLECTION } from './types';

describe('ga4 property match and pull (AC-3)', () => {
  const instanceId = 'inst-ga4';
  const workspaceId = 'ws-ga4';
  const property = 'properties/222';
  const domain = 'example.com';
  const now = new Date('2026-12-10T12:00:00');

  let store: StoreService;

  beforeEach(() => {
    const sqlite = new SqliteStore(':memory:');
    store = new StoreService();
    store.attachForTests(sqlite);
  });

  it('suggests the property whose web stream matches the domain first', () => {
    const ranked = rankGa4Properties(domain, accountSummariesFixture);
    expect(ranked[0]?.property).toBe('properties/222');
    expect(suggestGa4Property(domain, accountSummariesFixture)).toBe(
      'properties/222',
    );
  });

  it('stores rows per path and date with organic and total metrics without duplicates on second pull', async () => {
    let pullCount = 0;
    const client: Ga4Client = {
      listAccountSummaries: async () => accountSummariesFixture,
      runLandingPageReport: async ({ organicOnly }) => {
        pullCount += 1;
        return organicOnly ? [...ga4OrganicRows] : [...ga4TotalRows];
      },
      runEventReport: async () => [],
    };

    await pullGa4Analytics(client, store, {
      instanceId,
      workspaceId,
      property,
      domainValue: domain,
      now,
    });

    const first = store.find(SEO_ANALYTICS_COLLECTION, { instanceId });
    expect(first.length).toBe(2);

    const blog = first.find((r) => r.path === '/blog/post');
    expect(blog).toMatchObject({
      sessionsOrganic: 10,
      sessionsTotal: 20,
      keyEventsOrganic: 2,
      keyEventsTotal: 4,
    });

    await pullGa4Analytics(client, store, {
      instanceId,
      workspaceId,
      property,
      domainValue: domain,
      now,
    });

    const second = store.find(SEO_ANALYTICS_COLLECTION, { instanceId });
    expect(second.length).toBe(2);
    const ids = second.map((r) => r.id);
    expect(new Set(ids).size).toBe(2);
    expect(ids).toContain(analyticsRowId(instanceId, '/blog/post', '2026-12-01'));
    expect(pullCount).toBe(4);
  });

  describe('stored rows', () => {
    const row = (landingPagePlusQueryString: string, sessions: number, date = '2026-12-01') => ({
      date,
      landingPagePlusQueryString,
      sessions,
      engagedSessions: sessions * 10,
      keyEvents: sessions * 100,
    });
    type Row = ReturnType<typeof row>;
    let asked: string[];

    const pull = (organic: Row[], total: Row[], instance = instanceId) =>
      pullGa4Analytics(
        {
          runEventReport: async () => [],
          listAccountSummaries: async () => [],
          runLandingPageReport: async ({ organicOnly, startDate }) => {
            asked.push(startDate);
            return organicOnly ? organic : total;
          },
        },
        store,
        { instanceId: instance, workspaceId, property, domainValue: domain, now },
      );
    const stored = (instance = instanceId) =>
      store.find(SEO_ANALYTICS_COLLECTION, {
        instanceId: instance,
        sort: [{ path: 'date', direction: 'asc' }],
      });
    /** A row as versions before this one stored it. */
    const putFormerRow = (path: string, date: string) =>
      store.put(SEO_ANALYTICS_COLLECTION, {
        id: createHash('sha256').update(`${path}\n${date}`).digest('hex'),
        workspaceId,
        instanceId,
        path,
        date,
        sessionsTotal: 1,
      });

    beforeEach(() => {
      asked = [];
    });

    it('keeps the rows of two sites with the same paths and dates apart', async () => {
      await pull([], [row('/', 1)], 'site-a');
      await pull([], [row('/', 2)], 'site-b');

      expect(stored('site-a')).toEqual([expect.objectContaining({ path: '/', sessionsTotal: 1 })]);
      expect(stored('site-b')).toEqual([expect.objectContaining({ path: '/', sessionsTotal: 2 })]);
    });

    it('adds up the address variants of a page, for organic and total', async () => {
      await pull(
        [row('/x', 1), row('/x?utm=1', 2)],
        [row('/x', 10), row('/x?utm=1', 3), row('/x/', 4)],
      );

      expect(stored()).toEqual([
        expect.objectContaining({
          path: '/x',
          sessionsOrganic: 3,
          engagedSessionsOrganic: 30,
          keyEventsOrganic: 300,
          sessionsTotal: 17,
          engagedSessionsTotal: 170,
          keyEventsTotal: 1700,
        }),
      ]);
    });

    it('does not add up different days', async () => {
      await pull([], [row('/x', 1, '2026-12-01'), row('/x', 2, '2026-12-02')]);

      expect(stored().map((r) => r.sessionsTotal)).toEqual([1, 2]);
    });

    it('does not count sessions without a landing page as visits to the home page', async () => {
      await pull([], [row('/', 5), row('(not set)', 2), row('', 1)]);

      expect(stored()).toHaveLength(2);
      expect(stored()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ path: '/', sessionsTotal: 5 }),
          expect.objectContaining({ path: '(not set)', sessionsTotal: 3 }),
        ]),
      );
    });

    it('leaves sessions without a landing page out of the important addresses', async () => {
      await pull([row('/', 1), row('(not set)', 9)], []);

      const tool = onpageTools.find(({ name }) => name === 'onpage_important_urls')!;
      const result = await tool.handler({ store, instanceId } as unknown as PackToolContext, {});

      expect(result).toMatchObject({ urls: [{ url: '/', keyEvents: 100 }] });
    });

    it('reads addresses with another address in the query', async () => {
      await pull([], [row('/login?next=https://example.com/b', 2), row('https://example.com/login/?a=1', 3)]);

      expect(stored()).toEqual([expect.objectContaining({ path: '/login', sessionsTotal: 5 })]);
    });

    it('asks for 16 months at first, also when there are Search Console rows', async () => {
      store.put('seo_rankings', { instanceId, date: '2026-12-07' });

      await pull([], [row('/', 1)]);

      expect(asked).toEqual(['2025-08-10', '2025-08-10']);
    });

    it('asks for the days from three before the newest row after that', async () => {
      await pull([], [row('/', 1, '2026-12-06')]);
      asked = [];

      await pull([], [row('/', 1, '2026-12-07')]);

      expect(asked).toEqual(['2026-12-03', '2026-12-03']);
    });

    it('pulls everything again in place of rows with the former ids', async () => {
      putFormerRow('/', '2026-01-05');
      putFormerRow('/', '2026-12-01');

      await pull([], [row('/', 7, '2026-01-05'), row('/', 9, '2026-12-01')]);

      expect(asked).toEqual(['2025-08-10', '2025-08-10']);
      expect(stored().map((r) => [r.date, r.sessionsTotal])).toEqual([
        ['2026-01-05', 7],
        ['2026-12-01', 9],
      ]);
    });

    it('drops a row that is gone from the answer, but no older row', async () => {
      await pull([], [row('/', 1, '2026-11-01'), row('/', 2, '2026-12-01'), row('/x', 3, '2026-12-01')]);

      await pull([], [row('/', 4, '2026-12-01')]);

      expect(stored().map((r) => [r.path, r.date, r.sessionsTotal])).toEqual([
        ['/', '2026-11-01', 1],
        ['/', '2026-12-01', 4],
      ]);
    });

    it('keeps what is stored when the answer has no rows at all', async () => {
      await pull([], [row('/', 1)]);

      await pull([], []);

      expect(stored()).toHaveLength(1);
    });
  });
});
