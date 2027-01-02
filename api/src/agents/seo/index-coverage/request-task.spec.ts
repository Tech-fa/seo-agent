import { createMailServiceStub } from '../../../../test/fixtures/mail-services-stub';
import { createGitServiceForTests } from '../../../../test/git-service-factory';
import { stubViewsService } from '../../../../test/stub-views-service';
import { AgentsService } from '../../../core/agents/agents.service';
import { TASKS_COLLECTION } from '../../../core/agents/seed-sync';
import { ApprovalsService } from '../../../core/approvals/approvals.service';
import { ChangesService } from '../../../core/changes/changes.service';
import { createConnectionsStub } from '../../../core/connections/test-connections-stub';
import { periodKeys } from '../../../core/instances/budget';
import { InstancesService } from '../../../core/instances/instances.service';
import { EventsService } from '../../../core/store/events.service';
import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import { PassContextStore } from '../../../core/tools/pass-context.store';
import { ToolsService } from '../../../core/tools/tools.service';
import { SEO_PAGES_COLLECTION } from '../crawl/persist';
import seoPack from '../index';
import { INDEX_REQUEST_BUDGET_KEY } from './request-indexing';
import {
  INDEX_REQUEST_BUDGET_LIMIT,
  SEO_INDEX_COVERAGE_COLLECTION,
  SEO_INDEX_DECISIONS_COLLECTION,
  SEO_INDEX_FOLLOWUPS_COLLECTION,
} from './types';

const INSTANCE = 'inst-seo';
const WORKSPACE = 'ws';
const TASK_ID = 'seo.request_confirm_indexing';
const URL = 'https://www.example.com/wanted';

describe('task request_confirm_indexing', () => {
  let store: StoreService;
  let agents: AgentsService;
  let instances: InstancesService;
  let approvals: ApprovalsService;
  let clicks: string[];
  let requestIndexing: () => Promise<Record<string, unknown>>;

  const storedTask = () => store.get(TASKS_COLLECTION, TASK_ID)!;
  const requestsLeft = () =>
    instances.budgetLeft(INSTANCE, INDEX_REQUEST_BUDGET_KEY, 'day', INDEX_REQUEST_BUDGET_LIMIT);

  beforeEach(() => {
    const sqlite = new SqliteStore(':memory:');
    store = new StoreService();
    store.attachForTests(sqlite);
    const events = new EventsService();
    events.attachForTests(sqlite);
    // The task as installs from before SE-187 stored it.
    store.put(TASKS_COLLECTION, {
      id: TASK_ID,
      kind: 'seo',
      name: 'Request and confirm indexing',
      instructions: 'Old text',
      allowedTools: ['browser.open', 'seo.index_inspect'],
      enabled: true,
      version: 1,
      seedVersion: 2,
      editedByYou: false,
    });
    agents = new AgentsService(store);
    agents.registerPackForTests(seoPack);

    const ids = { instanceId: INSTANCE, workspaceId: WORKSPACE };
    store.put('instances', {
      id: INSTANCE,
      workspaceId: WORKSPACE,
      kindId: 'seo',
      settings: { searchConsoleProperty: 'sc-domain:example.com' },
      state: { status: 'running', taskId: TASK_ID },
      budgetCounters: {},
    });
    store.put(SEO_INDEX_COVERAGE_COLLECTION, {
      ...ids,
      generatedAt: '2026-12-16T00:00:00.000Z',
      sitemapUrls: [URL],
    });
    store.put(SEO_INDEX_DECISIONS_COLLECTION, {
      ...ids,
      id: `${INSTANCE}:${Buffer.from(URL).toString('base64url')}`,
      url: URL,
      decision: 'index',
      reason: 'Important',
    });
    store.put(SEO_PAGES_COLLECTION, { ...ids, url: URL, finalUrl: URL, status: 200 });

    clicks = [];
    const browser = {
      open: async () => ({}),
      waitFor: async () => undefined,
      type: async () => undefined,
      click: async (_workspaceId: string, selector: string) => {
        clicks.push(selector);
      },
    };
    const git = createGitServiceForTests(agents, events, store);
    const mail = createMailServiceStub();
    approvals = new ApprovalsService(store, events, agents, mail as never, git);
    instances = new InstancesService(store, events, {} as never, agents, createConnectionsStub());
    const tools = new ToolsService(
      store,
      events,
      agents,
      instances,
      stubViewsService(),
      new PassContextStore(),
      new ChangesService(),
      git,
      browser as never,
      mail,
      approvals,
    );
    tools.onModuleInit();
    tools.beginPass(INSTANCE, 'run-1', storedTask().allowedTools as string[]);
    requestIndexing = async () => {
      const result = await tools.callToolForToken(tools.getSessionToken(INSTANCE), {
        name: 'seo.index_request',
        arguments: { url: URL },
      });
      const text = result.content[0]!.text;
      return result.isError ? { error: text } : JSON.parse(text);
    };
  });

  it('gives the tool to an install that already has the task', () => {
    expect(storedTask()).toMatchObject({
      allowedTools: ['browser.open', 'seo.index_inspect', 'seo.index_request'],
      version: 2,
    });
  });

  it('requests indexing without an approval by default and counts it against the daily limit', async () => {
    expect(await requestIndexing()).toMatchObject({ ok: true });

    expect(clicks).toContain('button[aria-label*="Request indexing"]');
    expect(store.find(SEO_INDEX_FOLLOWUPS_COLLECTION, { instanceId: INSTANCE })).toMatchObject([
      { url: URL },
    ]);
    expect(requestsLeft()).toBe(INDEX_REQUEST_BUDGET_LIMIT - 1);
    expect(approvals.listPending()).toEqual([]);
  });

  it('refuses a request above the daily limit without opening Search Console', async () => {
    store.patch('instances', INSTANCE, {
      budgetCounters: {
        [INDEX_REQUEST_BUDGET_KEY]: {
          day: { periodKey: periodKeys().day, count: INDEX_REQUEST_BUDGET_LIMIT },
        },
      },
    });

    expect(await requestIndexing()).toMatchObject({ ok: false, code: 'over_budget' });
    expect(clicks).toEqual([]);
  });

  it('keeps the daily limit and the action type on the task', () => {
    expect(storedTask().limits).toMatchObject({
      budgetKey: INDEX_REQUEST_BUDGET_KEY,
      actionType: 'seo.requestIndexing',
    });
    expect(agents.getBudgets('seo')).toContainEqual(
      expect.objectContaining({
        namespacedKey: INDEX_REQUEST_BUDGET_KEY,
        period: 'day',
        default: INDEX_REQUEST_BUDGET_LIMIT,
      }),
    );
    expect(approvals.resolveApprovalMode(INSTANCE, 'seo.requestIndexing')).toBe('auto');
  });
});
