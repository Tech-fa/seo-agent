import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import { AgentsService } from '../../../core/agents/agents.service';
import { executeViewQuery } from '../../../core/views/query-executor';
import { defineAgentPack } from '../../../core/sdk';
import { storeRankingRows } from '../search-console/rankings-store';
import { buildRankEvidence } from './evidence';
import {
  changeMarkerDates,
  overviewWidgetQueries,
  seoOverviewSeedView,
} from './overview';
import type { SeoRankBaseline } from './types';

describe('seo rank evidence and overview (AC-4)', () => {
  let store: StoreService;
  let agents: AgentsService;

  beforeEach(() => {
    store = new StoreService();
    store.attachForTests(new SqliteStore(':memory:'));
    agents = new AgentsService(store);
    agents.registerPackForTests(
      defineAgentPack({
        manifest: {
          id: 'seo',
          name: 'SEO',
          version: '0',
          description: 'test',
          rolePrompt: 'r',
          requires: {},
        },
        viewableCollections: [
          { name: 'rankings', description: 'Rankings' },
          { name: 'analytics', description: 'Analytics' },
        ],
      }),
    );

    storeRankingRows(store, {
      instanceId: 'ins-1',
      workspaceId: 'ws-1',
      property: 'sc-domain:example.com',
      dataThrough: '2026-01-03',
      isFirstRun: true,
      rows: [
        {
          page: 'https://www.example.com/',
          query: 'brand',
          date: '2026-01-01',
          clicks: 5,
          impressions: 50,
          ctr: 0.1,
          position: 4,
        },
        {
          page: 'https://www.example.com/',
          query: 'brand',
          date: '2026-01-02',
          clicks: 6,
          impressions: 60,
          ctr: 0.1,
          position: 3.5,
        },
      ],
    });

    store.put('seo_analytics', {
      id: 'm1',
      workspaceId: 'ws-1',
      instanceId: 'ins-1',
      date: '2026-01-01',
      keyEventsTotal: 2,
    });
    store.put('seo_analytics', {
      id: 'm2',
      workspaceId: 'ws-1',
      instanceId: 'ins-1',
      date: '2026-01-02',
      keyEventsTotal: 1,
    });

    store.put('changes', {
      id: 'chg-1',
      workspaceId: 'ws-1',
      instanceId: 'ins-1',
      kindId: 'seo',
      changeKind: 'page',
      targets: ['https://www.example.com/'],
      pushed: true,
      recordedAt: '2026-01-02T15:00:00.000Z',
      state: 'complete',
    });
  });

  it('includes per-query numbers and daily series in evidence', () => {
    const baseline: SeoRankBaseline = {
      page: 'https://www.example.com/',
      kind: 'page',
      commitAt: '2026-01-10T00:00:00.000Z',
      baselineStart: '2026-01-01',
      baselineEnd: '2026-01-09',
      queries: [
        { query: 'brand', clicks: 5, impressions: 50, position: 4 },
      ],
      total: { clicks: 5, impressions: 50, position: 4 },
      trackedQueryStrings: ['brand'],
    };

    const evidence = buildRankEvidence({
      baseline,
      perQuery: [
        {
          query: 'brand',
          clicks: 6,
          impressions: 60,
          position: 3.5,
          baseline: { query: 'brand', clicks: 5, impressions: 50, position: 4 },
          window: { query: 'brand', clicks: 6, impressions: 60, position: 3.5 },
        },
      ],
      dailySeries: [
        { date: '2026-01-01', clicks: 5, impressions: 50, position: 4 },
        { date: '2026-01-02', clicks: 6, impressions: 60, position: 3.5 },
      ],
      control: {
        baseline: { clicks: 10, impressions: 100, position: 5 },
        window: { clicks: 12, impressions: 120, position: 4.8 },
      },
      page: {
        baseline: { clicks: 5, impressions: 50, position: 4 },
        window: { clicks: 6, impressions: 60, position: 3.5 },
      },
      verdict: 'keep',
    });

    expect(evidence.perQuery).toHaveLength(1);
    expect(evidence.dailySeries).toHaveLength(2);
    expect((evidence.before as { queries: unknown[] }).queries[0]).toMatchObject({
      query: 'brand',
      clicks: 5,
    });
    expect((evidence.after as { dailySeries: unknown[] }).dailySeries).toHaveLength(2);
  });

  it('overview view exposes four series and change markers', () => {
    const queries = overviewWidgetQueries(seoOverviewSeedView);
    expect(queries).toHaveLength(4);

    const rows = queries.map((query) =>
      executeViewQuery(store, {
        workspaceId: 'ws-1',
        instanceId: 'ins-1',
        kindId: 'seo',
        agents,
        query: query as never,
      }),
    );

    expect(rows[0][0]).toMatchObject({ date: '2026-01-01', clicks: 5 });
    expect(rows[1][0]).toMatchObject({ impressions: 50 });
    expect(rows[2][0].position).toBeCloseTo(4, 1);
    expect(rows[3][0]).toMatchObject({ keyEvents: 2 });

    const markers = changeMarkerDates(store, 'ins-1');
    expect(markers).toEqual(['2026-01-02']);
    for (const widget of (
      seoOverviewSeedView.body as { widgets: Array<{ options?: { markers?: unknown } }> }
    ).widgets) {
      expect(widget.options?.markers).toBeDefined();
    }
  });
});