import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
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
  const now = new Date('2026-12-10T12:00:00.000Z');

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
    expect(ids).toContain(analyticsRowId('/blog/post', '2026-12-01'));
    expect(pullCount).toBe(4);
  });
});