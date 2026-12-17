import { EventsService } from '../../../core/store/events.service';
import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import type { IBrowserService, IInstancesService } from '../../../core/sdk';
import {
  budgetLeft,
  incrementBudgetCounter,
  periodKeys,
} from '../../../core/instances/budget';
import type { InstanceBudgetCounters } from '../../../core/instances/instance.types';
import { toInstanceRecord } from '../../../core/instances/instance.mapper';
import { SEO_PAGES_COLLECTION } from '../crawl/persist';
import type { PageFacts } from '../crawl/types';
import {
  INDEX_REQUEST_BUDGET_KEY,
  advanceIndexingFollowups,
  runRequestIndexing,
} from './request-indexing';
import { SEO_INDEX_DECISIONS_COLLECTION, SEO_INDEX_FOLLOWUPS_COLLECTION } from './types';

const url = 'https://www.example.com/wanted';
const other = 'https://www.example.com/other';

function pageFacts(target: string): PageFacts {
  return {
    url: target,
    finalUrl: target,
    status: 200,
    redirectChain: [target],
    canonical: null,
    metaRobots: null,
    xRobotsTag: null,
    title: 'Page',
    description: 'd',
    h1s: ['H'],
    headings: [],
    internalLinks: [],
    jsonLd: [],
    fetchedAt: '2026-12-16T00:00:00.000Z',
    renderedInChrome: false,
  };
}

describe('request indexing (AC-4)', () => {
  let store: StoreService;
  let instances: IInstancesService;
  const instanceId = 'inst-req';
  const workspaceId = 'ws-req';
  let inspectCalls: string[];
  let flowCalls: string[];

  const browser = {
    moduleId: 'browser' as const,
    open: jest.fn(),
    read: jest.fn(),
    screenshot: jest.fn(),
    click: jest.fn(),
    type: jest.fn(),
    waitFor: jest.fn(),
    download: jest.fn(),
    describeInput: jest.fn(),
    setViewport: jest.fn(),
    evaluatePage: jest.fn(),
    chromeProfileDir: () => '/tmp/chrome',
    setDriverForTests: jest.fn(),
  } satisfies IBrowserService;

  beforeEach(() => {
    inspectCalls = [];
    flowCalls = [];
    const backend = new SqliteStore(':memory:');
    store = new StoreService();
    store.attachForTests(backend);
    const events = new EventsService();
    events.attachForTests(backend);
    store.put('instances', {
      id: instanceId,
      workspaceId,
      kindId: 'seo',
      settings: { searchConsoleProperty: 'sc-domain:example.com' },
      state: { status: 'idle' },
      budgetCounters: {},
    });
    store.put(SEO_INDEX_DECISIONS_COLLECTION, {
      id: Buffer.from(url).toString('base64url'),
      instanceId,
      workspaceId,
      url,
      decision: 'index',
      reason: 'Important',
      decidedAt: '2026-12-16T00:00:00.000Z',
    });
    store.put(SEO_PAGES_COLLECTION, {
      ...pageFacts(url),
      id: 'p1',
      crawlId: 'c1',
    });
    store.put(SEO_INDEX_DECISIONS_COLLECTION, {
      id: Buffer.from(other).toString('base64url'),
      instanceId,
      workspaceId,
      url: other,
      decision: 'index',
      reason: 'Also wants indexing',
      decidedAt: '2026-12-16T00:00:00.000Z',
    });

    const mockInstances: IInstancesService = {
      moduleId: 'instances',
      get: (id) => toInstanceRecord(store.get('instances', id)!),
      incrementBudget: (id, budgetKey, period) => {
        const doc = store.get('instances', id)!;
        const budgetCounters = incrementBudgetCounter(
          (doc.budgetCounters ?? {}) as InstanceBudgetCounters,
          budgetKey,
          period,
        );
        store.patch('instances', id, { budgetCounters });
        return toInstanceRecord(store.get('instances', id)!);
      },
      budgetLeft: (id, budgetKey, period, limit) => {
        const doc = store.get('instances', id)!;
        return budgetLeft(
          (doc.budgetCounters ?? {}) as InstanceBudgetCounters,
          budgetKey,
          period,
          limit,
        );
      },
    } as IInstancesService;
    instances = mockInstances;
  });

  it('requests indexing within budget and re-inspects daily until indexed', async () => {
    let inspectionVerdict = 'FAIL';
    const inspectUrl = async (target: string) => {
      inspectCalls.push(target);
      return {
        inspectedAt: new Date().toISOString(),
        inspection: {
          inspectionResult: {
            indexStatusResult: {
              verdict: inspectionVerdict === 'PASS' ? 'PASS' : 'FAIL',
              coverageState:
                inspectionVerdict === 'PASS'
                  ? 'Submitted and indexed'
                  : 'Discovered - not indexed',
            },
          },
        },
      };
    };

    const browserFlow = async (
      _b: IBrowserService,
      _w: string,
      _i: string,
      target: string,
    ) => {
      flowCalls.push(target);
      return { ok: true as const, outcome: 'requested' as const };
    };

    const first = await runRequestIndexing({
      store,
      instances,
      instanceId,
      workspaceId,
      url,
      sitemapUrls: [url, other],
      propertyUrl: 'sc-domain:example.com',
      browser,
      browserFlow,
      inspectUrl,
    });
    expect(first).toEqual(expect.objectContaining({ ok: true }));
    expect(flowCalls).toEqual([url]);
    expect(inspectCalls.length).toBeGreaterThanOrEqual(1);

    const dayKey = periodKeys().day;
    const exhaustedBudget = {
      ...store.get('instances', instanceId)!,
      budgetCounters: {
        [INDEX_REQUEST_BUDGET_KEY]: {
          day: { periodKey: dayKey, count: 10 },
        },
      },
    };
    store.put('instances', exhaustedBudget);

    const second = await runRequestIndexing({
      store,
      instances,
      instanceId,
      workspaceId,
      url: other,
      sitemapUrls: [url, other],
      propertyUrl: 'sc-domain:example.com',
      browser,
      browserFlow,
      inspectUrl,
    });
    expect(second).toEqual({
      ok: false,
      code: 'over_budget',
      message: 'Indexing request daily budget exhausted.',
    });

    let day = 0;
    const advanceOneDay = () => {
      day += 1;
      const now = new Date(`2026-12-${16 + day}T08:00:00.000Z`);
      return advanceIndexingFollowups(store, instanceId, inspectUrl, now);
    };

    await advanceOneDay();
    await advanceOneDay();
    inspectionVerdict = 'PASS';
    const finish = await advanceOneDay();
    expect(finish.inspected).toBeGreaterThanOrEqual(1);
    const followup = store.find(SEO_INDEX_FOLLOWUPS_COLLECTION, { instanceId })[0];
    expect(followup?.outcome).toBe('indexed');
    expect(followup?.completedAt).toBeTruthy();
  });
});