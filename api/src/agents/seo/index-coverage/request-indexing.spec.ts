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
import { decideIndexForUrl } from './decide';
import {
  INDEX_REQUEST_BUDGET_KEY,
  advanceIndexingFollowups,
  runRequestIndexing,
} from './request-indexing';
import {
  SEO_INDEX_COVERAGE_COLLECTION,
  SEO_INDEX_DECISIONS_COLLECTION,
  SEO_INDEX_FOLLOWUPS_COLLECTION,
} from './types';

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
  const inspectedAs = (verdict: 'PASS' | 'FAIL') => async () => ({
    inspectedAt: '2026-12-17T08:00:00.000Z',
    inspection: { inspectionResult: { indexStatusResult: { verdict } } },
  });
  const request = (agent: string) =>
    runRequestIndexing({
      store,
      instances,
      instanceId: agent,
      workspaceId,
      url,
      sitemapUrls: [url],
      propertyUrl: 'sc-domain:example.com',
      browser,
      browserFlow: async () => ({ ok: true, outcome: 'requested' }),
      inspectUrl: inspectedAs('FAIL'),
    });
  const followupsOf = (agent: string) =>
    store.find(SEO_INDEX_FOLLOWUPS_COLLECTION, { instanceId: agent });

  describe('with a second agent on the site', () => {
    const second = 'inst-second';
    const decide = (agent: string, decision: 'index' | 'exclude') =>
      decideIndexForUrl(store, agent, workspaceId, { url, decision, reason: 'Reason' });

    beforeEach(() => {
      store.put('instances', { ...store.get('instances', instanceId)!, id: second });
      for (const agent of [instanceId, second]) {
        store.put(SEO_INDEX_COVERAGE_COLLECTION, {
          instanceId: agent,
          workspaceId,
          generatedAt: '2026-12-16T00:00:00.000Z',
          sitemapNotIndexed: [{ url, evidence: {} }],
        });
      }
    });

    it('uses the decision of the agent that asks', async () => {
      decide(instanceId, 'index');
      decide(second, 'exclude');

      expect(await request(instanceId)).toMatchObject({ ok: true });
      expect(await request(second)).toMatchObject({ ok: false, code: 'no_decision' });
    });

    it('does not use a decision of the other agent from before the update', async () => {
      expect(await request(second)).toMatchObject({ ok: false, code: 'no_decision' });
    });

    it('ends the follow-up of each agent', async () => {
      decide(instanceId, 'index');
      decide(second, 'index');
      await request(instanceId);
      await request(second);

      const now = new Date('2026-12-17T08:00:00.000Z');
      await advanceIndexingFollowups(store, instanceId, inspectedAs('PASS'), now);
      await advanceIndexingFollowups(store, second, inspectedAs('PASS'), now);

      expect(followupsOf(instanceId)).toMatchObject([{ outcome: 'indexed' }]);
      expect(followupsOf(second)).toMatchObject([{ outcome: 'indexed' }]);
    });
  });

  describe('with rows stored before the id named the agent', () => {
    beforeEach(() => {
      store.put(SEO_INDEX_FOLLOWUPS_COLLECTION, {
        id: Buffer.from(url).toString('base64url'),
        instanceId,
        workspaceId,
        url,
        requestedAt: '2026-12-10T00:00:00.000Z',
        inspectDays: 3,
      });
    });

    it('continues the follow-up', async () => {
      const now = new Date('2026-12-17T08:00:00.000Z');
      await advanceIndexingFollowups(store, instanceId, inspectedAs('PASS'), now);

      expect(followupsOf(instanceId)).toMatchObject([{ outcome: 'indexed', inspectDays: 4 }]);
    });

    it('accepts the decision, and a new request replaces the follow-up', async () => {
      expect(await request(instanceId)).toMatchObject({ ok: true });

      expect(followupsOf(instanceId)).toMatchObject([{ inspectDays: 0 }]);
    });
  });
});
