import { EventsService } from '../../../core/store/events.service';
import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import type { PackToolContext } from '../../../core/sdk';
import {
  canInspectUrl,
  recordInspectCall,
} from './inspect-quota';
import { putPullState, storeRankingRows } from './rankings-store';
import * as pullModule from './pull';
import { searchConsoleTools } from './tools';
import type { SearchConsoleClient } from './types';
import { MAX_URL_INSPECTIONS_PER_DAY } from './types';

function toolByName(name: string) {
  const tool = searchConsoleTools.find((t) => t.name === name);
  if (!tool) {
    throw new Error(`missing tool ${name}`);
  }
  return tool;
}

describe('search console tools (AC-3)', () => {
  let store: StoreService;
  let events: EventsService;
  const instanceId = 'inst-seo';
  const workspaceId = 'ws-seo';
  let apiCalls: Array<{ method: string; siteUrl: string }>;

  beforeEach(() => {
    apiCalls = [];
    const backend = new SqliteStore(':memory:');
    store = new StoreService();
    store.attachForTests(backend);
    events = new EventsService();
    events.attachForTests(backend);
    jest
      .spyOn(pullModule, 'createGoogleSearchConsoleClient')
      .mockResolvedValue(mockClient());
    store.put('instances', {
      id: instanceId,
      workspaceId,
      kindId: 'seo',
      settings: { searchConsoleProperty: 'sc-domain:example.com' },
      state: { status: 'idle' },
    });
    putPullState(store, instanceId, workspaceId, {
      property: 'sc-domain:example.com',
      dataThrough: '2026-12-13',
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  function mockClient(): SearchConsoleClient {
    return {
      listSites: async () => ['sc-domain:example.com'],
      querySearchAnalytics: async () => [],
      listSitemaps: async (siteUrl) => {
        apiCalls.push({ method: 'sitemaps_list', siteUrl });
        return { sitemap: [{ path: 'https://www.example.com/sitemap.xml' }] };
      },
      submitSitemap: async (siteUrl, feedpath) => {
        apiCalls.push({ method: 'sitemaps_submit', siteUrl });
        return { siteUrl, feedpath };
      },
      inspectUrl: async (siteUrl, inspectionUrl) => {
        apiCalls.push({ method: 'inspect', siteUrl });
        return { inspectionUrl, verdict: 'INDEXED' };
      },
    };
  }

  function ctx(): PackToolContext {
    return {
      store,
      events,
      workspaceId,
      instanceId,
      connections: {
        moduleId: 'connections',
        missingConnections: () => [],
        listConnections: () => [],
        connect: async () => ({ authorizationUrl: '' }),
        reconnect: async () => ({ authorizationUrl: '' }),
        disconnect: () => undefined,
        getClient: async () => ({}) as never,
        request: async (fn) => fn(),
        refreshScopeState: () => undefined,
        getPageSpeedInsightsApiKey: () => null,
      },
    };
  }

  it('calls sitemap APIs with the property and stores inspection results', async () => {
    const listTool = toolByName('sitemaps_list');
    await listTool.handler(ctx(), {});
    expect(apiCalls.some((c) => c.method === 'sitemaps_list')).toBe(true);
    expect(apiCalls[0]?.siteUrl).toBe('sc-domain:example.com');

    const submitTool = toolByName('sitemaps_submit');
    await submitTool.handler(ctx(), { feedpath: 'https://www.example.com/sitemap.xml' });
    expect(apiCalls.some((c) => c.method === 'sitemaps_submit')).toBe(true);

    const inspectTool = toolByName('index_inspect');
    const result = (await inspectTool.handler(ctx(), {
      url: 'https://www.example.com/',
    })) as { inspection?: unknown; refused?: boolean };
    expect(result.refused).toBeUndefined();
    expect(result.inspection).toBeDefined();
    const stored = store.find('seo_index_state', { instanceId, limit: 1 });
    expect(stored.length).toBe(1);
  });

  it('counts only the rows of the agent that asks when two agents share a property', async () => {
    const storeClicks = (agent: string, clicks: number) =>
      storeRankingRows(store, {
        instanceId: agent,
        workspaceId,
        property: 'sc-domain:example.com',
        dataThrough: '2026-12-13',
        isFirstRun: true,
        rows: [
          {
            page: 'https://www.example.com/',
            query: 'q',
            date: '2026-12-01',
            clicks,
            impressions: 100,
            ctr: 0.1,
            position: 4,
          },
        ],
      });
    storeClicks(instanceId, 10);
    storeClicks('inst-other', 11);

    const result = await toolByName('rankings_query').handler(ctx(), {
      startDate: '2026-12-01',
      endDate: '2026-12-13',
    });

    expect(result).toMatchObject({ clicks: 10, impressions: 100, rowCount: 1 });
  });

  it('refuses inspect after 1,800 calls in a day', async () => {
    const now = new Date('2026-12-16T10:00:00Z');
    jest.useFakeTimers({ now });
    for (let i = 0; i < MAX_URL_INSPECTIONS_PER_DAY; i += 1) {
      recordInspectCall(store, instanceId, workspaceId, now);
    }
    expect(canInspectUrl(store, instanceId, now)).toBe(false);

    const inspectTool = toolByName('index_inspect');
    const result = (await inspectTool.handler(ctx(), {
      url: 'https://www.example.com/page',
    })) as { refused?: boolean; code?: string };
    expect(result.refused).toBe(true);
    expect(result.code).toBe('inspect_quota_exceeded');
  });
});