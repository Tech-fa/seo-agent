import { createScopedStore } from '../../../core/tools/scoped-store';
import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import type { AgentsService } from '../../../core/agents/agents.service';
import { createBuiltinTools } from '../../../core/tools/builtin-tools';
import { executeViewQuery } from '../../../core/views/query-executor';
import { validateViewCollections } from '../../../core/views/view.schema';
import type { ViewWidget } from '../../../core/views/view.types';
import type { PackToolContext } from '../../../core/sdk';
import seoPack from '../index';
import { syncGa4Analytics } from '../analytics/sync';
import type { AiSourceClient, Ga4Client, Ga4EventRow } from '../analytics/types';
import type { SeoFindingDocument } from '../crawl/types';
import type { LeadActionFact } from './types';
import { getLeadTracking, refreshLeadTracking } from './store';

jest.mock('../crawl/resolve-host', () => ({ resolveHost: async () => 'ok' }));

const NOW = new Date('2026-12-10T12:00:00');
const TOMORROW = new Date('2026-12-11T12:00:00');
const scope = { workspaceId: 'ws-1', instanceId: 'ins-1' };
const PHONE: LeadActionFact = { type: 'phone', target: '+15550100' };
const FORM: LeadActionFact = { type: 'form', target: 'contact' };
const PAGE_VIEWS: Ga4EventRow = { name: 'page_view', count: 90, keyEvents: 0 };

describe('lead tracking', () => {
  let store: StoreService;
  let events: Ga4EventRow[];
  let asked: { property: string; startDate: string; endDate: string }[];
  let client: Ga4Client & AiSourceClient;

  beforeEach(() => {
    jest.useFakeTimers({ now: NOW, doNotFake: ['setTimeout', 'setImmediate', 'nextTick'] });
    store = new StoreService();
    store.attachForTests(new SqliteStore(':memory:'));
    events = [PAGE_VIEWS];
    asked = [];
    client = {
      listAccountSummaries: async () => [],
      runLandingPageReport: async () => [
        {
          date: '2026-12-01',
          landingPagePlusQueryString: '/',
          sessions: 9,
          engagedSessions: 5,
          keyEvents: 0,
        },
      ],
      runAiSourceReport: async () => [
        {
          date: '2026-12-01',
          landingPagePlusQueryString: '/',
          source: 'chatgpt.com',
          medium: 'referral',
          sessions: 4,
          keyEvents: 0,
        },
      ],
      runEventReport: async (input) => {
        asked.push(input);
        return events;
      },
    };
    addInstance(scope.instanceId, { ga4Property: 'properties/1' });
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  function addInstance(id: string, settings: Record<string, unknown>): void {
    store.put('instances', {
      id,
      workspaceId: scope.workspaceId,
      kindId: 'seo',
      settings,
      state: { status: 'idle' },
      profile: { domain: { value: 'example.com' } },
    });
  }

  function crawled(
    pages: Record<string, LeadActionFact[] | undefined>,
    crawlId = 'crawl-1',
    instanceId = scope.instanceId,
  ): void {
    for (const page of store.find('seo_pages', { instanceId })) {
      store.delete('seo_pages', page.id);
    }
    store.put('seo_crawls', {
      ...scope,
      instanceId,
      id: crawlId,
      baseUrl: 'https://example.com',
      finishedAt: `2026-12-0${crawlId.slice(-1)}T00:00:00.000Z`,
    });
    for (const [path, leadActions] of Object.entries(pages)) {
      store.put('seo_pages', {
        ...scope,
        instanceId,
        id: `${crawlId}:${instanceId}:${path}`,
        finalUrl: `https://example.com${path}`,
        status: 200,
        leadActions,
      });
    }
  }

  const seoAgents = (): AgentsService =>
    ({
      getViewableCollections: () =>
        seoPack.viewableCollections!.map((collection) => ({
          ...collection,
          namespacedName: `seo_${collection.name}`,
        })),
    }) as unknown as AgentsService;

  const sync = (): Promise<void> => syncGa4Analytics(store, client);
  const findings = (): SeoFindingDocument[] =>
    store.find('seo_findings', {}) as unknown as SeoFindingDocument[];
  const status = (): string => getLeadTracking(store, scope.instanceId).status;

  async function tool(
    name: string,
    instanceId = scope.instanceId,
  ): Promise<Record<string, unknown>> {
    const definition = seoPack.tools!.find((t) => t.name === name)!;
    const ctx = {
      ...scope,
      instanceId,
      store: createScopedStore(store, { ...scope, instanceId, kindId: 'seo' }),
      profile: { domain: { value: 'https://example.com' } },
    } as unknown as PackToolContext;
    return (await definition.handler(ctx, {})) as Record<string, unknown>;
  }

  describe('a site with tracking', () => {
    beforeEach(async () => {
      events = [
        PAGE_VIEWS,
        { name: 'generate_lead', count: 3, keyEvents: 3 },
        { name: 'purchase', count: 8, keyEvents: 5 },
      ];
      crawled({ '/': [PHONE] });
      await sync();
    });

    it('raises no finding and names the key events', async () => {
      expect(status()).toBe('tracked');
      expect(findings()).toEqual([]);
      const report = await tool('lead_tracking_report');
      expect(report.keyEvents).toEqual([
        { name: 'purchase', count: 5 },
        { name: 'generate_lead', count: 3 },
      ]);
      expect(report.message).toContain('purchase (5) and generate_lead (3)');
      expect(report.howToFix).toEqual([]);
    });

    it('asks GA4 about 28 days, today included', () => {
      expect(asked).toEqual([
        {
          property: 'properties/1',
          startDate: '2026-11-13',
          endDate: '2026-12-10',
        },
      ]);
    });

    it('shows a real zero as zero', async () => {
      const { rows } = await tool('analytics_query');
      expect(rows).toEqual([
        expect.objectContaining({ keyEventsOrganic: 0, keyEventsTotal: 0 }),
      ]);
      const { urls } = await tool('onpage_important_urls');
      expect(urls).toEqual([expect.objectContaining({ keyEvents: 0 })]);
    });
  });

  describe('a site with lead actions and no key events', () => {
    beforeEach(async () => {
      crawled({ '/': [PHONE], '/contact': [PHONE, FORM], '/about': [] });
      await sync();
    });

    it('raises one finding with the pages, the actions and the fix', () => {
      expect(status()).toBe('not_tracked');
      expect(findings()).toHaveLength(1);
      expect(findings()[0]).toMatchObject({
        category: 'lead-tracking-missing',
        severity: 'medium',
        url: 'https://example.com',
        state: 'open',
        crawlId: 'crawl-1',
        firstSeenCrawlId: 'crawl-1',
        resolvedAt: null,
        workspaceId: 'ws-1',
        instanceId: 'ins-1',
        evidence: {
          summary: expect.stringContaining(
            'has phone links and forms, but GA4 received no key events from 2026-11-13 to 2026-12-10',
          ),
          property: 'properties/1',
          windowStart: '2026-11-13',
          windowEnd: '2026-12-10',
          leadActions: [
            {
              ...PHONE,
              pageCount: 2,
              pages: ['https://example.com/', 'https://example.com/contact'],
            },
            { ...FORM, pageCount: 1, pages: ['https://example.com/contact'] },
          ],
        },
      });
    });

    it('is a recommendation, and says the agent does not add the code', () => {
      const [finding] = findings();
      expect(finding!.recommendation).toBe(true);
      const fix = finding!.evidence.howToFix as string[];
      expect(fix[0]).toContain(
        'for a click on a tel: link and a form that was sent, then mark it as a key event',
      );
      expect(fix.at(-1)).toContain('does not add tracking code');
      expect(fix.at(-1)).toContain('visitor consent');
      expect(fix).toHaveLength(2);
    });

    it('shows "not measured" in tool answers, with the reason', async () => {
      const reason = {
        status: 'not_tracked',
        message: expect.stringContaining('Leads are not being measured'),
      };
      const analytics = await tool('analytics_query');
      expect(analytics.keyEventTracking).toEqual(reason);
      expect(analytics.rows).toEqual([
        expect.objectContaining({
          path: '/',
          sessionsTotal: 9,
          keyEventsOrganic: 'not measured',
          keyEventsTotal: 'not measured',
        }),
      ]);
      const important = await tool('onpage_important_urls');
      expect(important.keyEventTracking).toEqual(reason);
      expect(important.urls).toEqual([
        expect.objectContaining({ keyEvents: 'not measured', clicks: 0 }),
      ]);
    });

    it('keeps a figure GA4 did record earlier', async () => {
      store.put('seo_analytics', {
        ...scope,
        id: 'old',
        path: '/old',
        date: '2026-06-01',
        keyEventsOrganic: 0,
        keyEventsTotal: 4,
      });
      const { rows } = await tool('analytics_query');
      expect(rows).toContainEqual(
        expect.objectContaining({
          path: '/old',
          keyEventsOrganic: 'not measured',
          keyEventsTotal: 4,
        }),
      );
    });

    it('is fixed once GA4 receives a key event, and opens again when it stops', async () => {
      events = [{ name: 'generate_lead', count: 1, keyEvents: 1 }];
      jest.setSystemTime(TOMORROW);
      await sync();
      expect(findings()).toEqual([
        expect.objectContaining({ state: 'fixed', resolvedAt: TOMORROW.toISOString() }),
      ]);

      // Later checks keep the day it was fixed.
      jest.setSystemTime(new Date('2026-12-11T18:00:00'));
      refreshLeadTracking(store, scope);
      expect(findings()[0]!.resolvedAt).toBe(TOMORROW.toISOString());

      crawled({ '/': [PHONE] }, 'crawl-2');
      events = [PAGE_VIEWS];
      jest.setSystemTime(new Date('2026-12-12T12:00:00'));
      await sync();
      expect(findings()).toEqual([
        expect.objectContaining({
          state: 'open',
          resolvedAt: null,
          firstSeenCrawlId: 'crawl-2',
        }),
      ]);
    });

    it('remembers when it was first seen, and that the owner accepted it', () => {
      crawled({ '/': [PHONE] }, 'crawl-2');
      refreshLeadTracking(store, scope);
      expect(findings()).toEqual([
        expect.objectContaining({
          state: 'open',
          firstSeenCrawlId: 'crawl-1',
          lastSeenCrawlId: 'crawl-2',
        }),
      ]);

      store.patch('seo_findings', findings()[0]!.id, { state: 'accepted' });
      refreshLeadTracking(store, scope);
      expect(findings()[0]!.state).toBe('accepted');
    });

    it('is fixed when the lead actions are gone', () => {
      crawled({ '/': [] }, 'crawl-2');
      refreshLeadTracking(store, scope);
      expect(status()).toBe('no_lead_actions');
      expect(findings()[0]!.state).toBe('fixed');
    });

    it('stays open when a crawl reads no page', () => {
      crawled({}, 'crawl-2');
      refreshLeadTracking(store, scope);
      expect(status()).toBe('not_tracked');
      expect(findings()[0]!.state).toBe('open');
    });

    it.each([
      [503, 'open'],
      [403, 'open'],
      [429, 'open'],
      [404, 'fixed'],
    ])('a page with the lead action that answers %i leaves it %s', (code, state) => {
      crawled({ '/': [] }, 'crawl-2');
      for (const path of ['/', '/contact']) {
        store.put('seo_pages', {
          ...scope,
          id: `crawl-2:${path}`,
          finalUrl: `https://example.com${path}`,
          status: path === '/' ? 200 : code,
          leadActions: [],
        });
      }
      for (let i = 0; i < 2; i += 1) {
        refreshLeadTracking(store, scope);
        expect(findings()[0]!.state).toBe(state);
      }
    });

    it('is fixed when only a page that never had one cannot be read', () => {
      crawled({ '/': [] }, 'crawl-2');
      store.put('seo_pages', {
        ...scope,
        id: 'crawl-2:x',
        finalUrl: 'https://example.com/other',
        status: 503,
        leadActions: [],
      });
      refreshLeadTracking(store, scope);
      expect(findings()[0]!.state).toBe('fixed');
    });

    it('does not push other findings out of a tool answer', async () => {
      crawled(
        Object.fromEntries(
          Array.from({ length: 60 }, (_, i) => [`/page-address-${i}`, [PHONE, FORM]]),
        ),
        'crawl-2',
      );
      refreshLeadTracking(store, scope);
      store.put('seo_findings', {
        ...scope,
        id: 'link',
        category: 'broken-internal-link',
        severity: 'low',
        state: 'open',
        url: 'https://example.com/a',
        evidence: {},
      });
      for (const name of ['crawl_diff', 'findings_list']) {
        const found = (await tool(name)).findings as SeoFindingDocument[];
        expect(found.map((f) => f.category)).toEqual([
          'broken-internal-link',
          'lead-tracking-missing',
        ]);
        expect(found[1]!.evidence.leadActions).toEqual([
          { ...FORM, pageCount: 60, pages: expect.arrayContaining([]) },
          { ...PHONE, pageCount: 60, pages: expect.arrayContaining([]) },
        ]);
        for (const action of found[1]!.evidence.leadActions as { pages: string[] }[]) {
          expect(action.pages).toHaveLength(3);
        }
      }
      expect(
        (findings().find((f) => f.category === 'lead-tracking-missing')!.evidence
          .leadActions as { pages: string[] }[])[0]!.pages,
      ).toHaveLength(20);
    });

    it('shows "not measured" when the agent reads the stored rows', async () => {
      const read = createBuiltinTools({ agents: seoAgents() } as never).find(
        (t) => t.name === 'store.read',
      )!;
      const ctx = {
        store: createScopedStore(store, { ...scope, kindId: 'seo' }),
        instance: { id: scope.instanceId, workspaceId: scope.workspaceId, kindId: 'seo' },
      } as never;
      const all = (await read.handler(ctx, { collection: 'seo_analytics' })) as {
        documents: { id: string }[];
      };
      const hidden = expect.objectContaining({
        keyEventsOrganic: 'not measured',
        keyEventsTotal: 'not measured',
        sessionsTotal: 9,
      });
      expect(all.documents).toEqual([hidden]);
      const id = all.documents[0]!.id;
      expect(await read.handler(ctx, { collection: 'seo_analytics', id })).toEqual({
        documents: [hidden],
      });
      expect(await read.handler(ctx, { collection: 'seo_analytics', id: 'none' })).toEqual({
        documents: [],
      });
      expect(await read.handler(ctx, { collection: 'seo_pages', limit: 1 })).toEqual({
        documents: [expect.objectContaining({ status: 200 })],
      });
    });
  });

  describe('how to fix it', () => {
    beforeEach(() => crawled({ '/': [PHONE] }));
    const fix = (): string[] => getLeadTracking(store, scope.instanceId).howToFix;

    it('says which events only need marking', async () => {
      events = [
        PAGE_VIEWS,
        { name: 'form_start', count: 9, keyEvents: 0 },
        { name: 'form_submit', count: 4, keyEvents: 0 },
        { name: 'click_to_call', count: 3, keyEvents: 0 },
        { name: 'quoteRequest', count: 2, keyEvents: 0 },
        { name: 'sign_up', count: 2, keyEvents: 0 },
        { name: 'recall_page', count: 1, keyEvents: 0 },
      ];
      await sync();
      expect(fix()[0]).toBe(
        'GA4 already receives form_submit, click_to_call, quoteRequest and sign_up. If that is a lead, mark it as a key event in GA4 (Admin, then Events). No code is needed. It counts from then on, so this notice clears after the next one.',
      );
      expect(fix()).toHaveLength(3);
    });

    it('keeps the record small on a site with hundreds of addresses', async () => {
      crawled({
        '/staff': Array.from({ length: 200 }, (_, n) => ({
          type: 'email' as const,
          target: `p${n}@example.com`,
        })),
      });
      await sync();
      expect((await tool('lead_tracking_report')).leadActionCount).toBe(200);
      expect(findings()[0]!.evidence.leadActionCount).toBe(200);
      expect(findings()[0]!.evidence.leadActions).toHaveLength(20);

      // The full count survives an outage and a change of property.
      crawled({}, 'crawl-2');
      refreshLeadTracking(store, scope);
      expect((await tool('lead_tracking_report')).leadActionCount).toBe(200);
      store.patch('instances', scope.instanceId, {
        settings: { ga4Property: 'properties/9' },
      });
      expect(await tool('lead_tracking_report')).toMatchObject({
        status: 'not_checked',
        leadActionCount: 200,
      });
    });

    it('starts with the Google tag when GA4 received nothing at all', async () => {
      events = [];
      await sync();
      expect(fix()[0]).toContain('received no events of any kind');
      expect(fix()[0]).toContain('properties/1');
    });

    it('fits the tool answer: the fix comes before the long page list', async () => {
      crawled(
        Object.fromEntries(
          Array.from({ length: 40 }, (_, i) => [
            `/a-rather-long-page-address-number-${i}`,
            Array.from({ length: 15 }, (_x, n) => ({
              type: 'email' as const,
              target: `person-${n}@example.com`,
            })),
          ]),
        ),
      );
      await sync();
      const report = await tool('lead_tracking_report');
      expect(report.leadActionCount).toBe(15);
      expect(report.leadActions).toHaveLength(10);
      expect((report.leadActions as { pages: string[]; pageCount: number }[])[0]).toMatchObject({
        pageCount: 40,
        pages: [expect.any(String), expect.any(String), expect.any(String)],
      });
      const seen = JSON.stringify(report).slice(0, 2000);
      expect(seen).toContain('does not add tracking code');
      expect(seen).toContain('"leadActionCount":15');
    });
  });

  describe('the views', () => {
    function widgets(slug: string): Record<string, unknown>[][] {
      const agents = seoAgents();
      const view = seoPack.seedViews!.find((v) => v.slug === slug)!;
      const list = (view.body as { widgets: ViewWidget[] }).widgets;
      expect(
        validateViewCollections({ title: slug, widgets: list }, 'seo', agents),
      ).toEqual([]);
      return list.filter((widget) => widget.query).map((widget) =>
        executeViewQuery(store, {
          ...scope,
          kindId: 'seo',
          query: widget.query!,
          agents,
        }),
      );
    }

    it('show "not measured" and the reason while leads are not tracked', async () => {
      crawled({ '/': [PHONE] });
      await sync();
      const [why, table] = widgets('landing-conversions');
      expect(why).toEqual([
        expect.objectContaining({
          advice: expect.stringMatching(/^This site has phone links.*visitor consent/s),
        }),
      ]);
      expect(table).toEqual([
        expect.objectContaining({
          sessionsTotal: 9,
          keyEventsOrganic: 'not measured',
          keyEventsTotal: 'not measured',
        }),
      ]);
      expect(widgets('overview').at(-1)).toEqual([
        { date: '2026-12-01', keyEvents: 'not measured' },
      ]);
    });

    it('show a real zero once leads are tracked', async () => {
      events = [{ name: 'generate_lead', count: 1, keyEvents: 1 }];
      crawled({ '/': [PHONE] });
      await sync();
      expect(widgets('landing-conversions')[1]).toEqual([
        expect.objectContaining({ keyEventsOrganic: 0, keyEventsTotal: 0 }),
      ]);
      expect(widgets('overview').at(-1)).toEqual([
        { date: '2026-12-01', keyEvents: 0 },
      ]);
    });

    it('show "not measured" for visits from AI assistants while leads are not tracked', async () => {
      crawled({ '/': [PHONE] });
      await sync();
      expect(widgets('ai-visibility').slice(-2)).toEqual([
        [expect.objectContaining({ assistant: 'ChatGPT', sessions: 4, keyEvents: 'not measured' })],
        [expect.objectContaining({ page: '/', sessions: 4, keyEvents: 'not measured' })],
      ]);
    });

    it('show a real zero for visits from AI assistants once leads are tracked', async () => {
      events = [{ name: 'generate_lead', count: 1, keyEvents: 1 }];
      crawled({ '/': [PHONE] });
      await sync();
      expect(widgets('ai-visibility').slice(-2)).toEqual([
        [expect.objectContaining({ assistant: 'ChatGPT', keyEvents: 0 })],
        [expect.objectContaining({ page: '/', keyEvents: 0 })],
      ]);
    });
  });

  it('raises nothing for a site with no lead actions, and still claims no zero', async () => {
    crawled({ '/': [], '/about': [] });
    await sync();
    expect(status()).toBe('no_lead_actions');
    expect(findings()).toEqual([]);
    const { rows } = await tool('analytics_query');
    expect(rows).toEqual([
      expect.objectContaining({ keyEventsTotal: 'not measured' }),
    ]);
  });

  it.each([
    ['no crawl', {}],
    ['a crawl from before lead actions were read', { '/': undefined }],
  ])('asks for a crawl when there is %s', async (_name, pages) => {
    crawled(pages);
    await sync();
    expect(status()).toBe('not_crawled');
    expect(getLeadTracking(store, scope.instanceId).message).toContain('Crawl the site');
    expect(findings()).toEqual([]);
  });

  describe('a site without a linked GA4 property', () => {
    beforeEach(() => {
      store.patch('instances', scope.instanceId, {
        settings: { ga4Property: '' },
      });
      crawled({ '/': [PHONE] });
    });

    it('is told that this cannot be checked', async () => {
      await sync();
      expect(asked).toEqual([]);
      expect(findings()).toEqual([]);
      const report = await tool('lead_tracking_report');
      expect(report.status).toBe('no_property');
      expect(report.message).toContain('cannot be checked');
      expect(report.message).toContain('Link one in the settings');
      const lead = seoPack.summaryProviders!.find((p) => p.id === 'lead_tracking')!;
      expect(await lead.summarize({ store, ...scope } as never)).toBe(report.message);
    });

    it('is told so even when no Google account answers', async () => {
      client.listAccountSummaries = async () => {
        throw new Error('not_connected');
      };
      addInstance('ins-2', {});
      await expect(sync()).rejects.toThrow('not_connected');
      expect(status()).toBe('no_property');
      // Views read the stored record, so every site needs its own.
      expect(
        store.find('seo_lead_tracking').map((r) => [r.id, r.status]).sort(),
      ).toEqual([
        ['ins-1', 'no_property'],
        ['ins-2', 'no_property'],
      ]);
    });

    it('is told so before the first daily run', async () => {
      const report = await tool('lead_tracking_report');
      expect(report).toMatchObject({ status: 'no_property', checkedAt: null });
    });

    it('stops saying so as soon as a property is linked, and the other way round', async () => {
      await sync();
      store.patch('instances', scope.instanceId, {
        settings: { ga4Property: 'properties/5' },
      });
      expect(status()).toBe('not_checked');
      await sync();
      expect(status()).toBe('not_tracked');
      store.patch('instances', scope.instanceId, { settings: { ga4Property: '' } });
      expect(status()).toBe('no_property');
      // Nothing was settled, so the finding stays.
      await sync();
      expect(findings()[0]!.state).toBe('open');
    });

    it('shows "not measured" for its important pages', async () => {
      await sync();
      store.put('seo_rankings', {
        ...scope,
        id: 'r',
        page: 'https://example.com/',
        query: 'x',
        date: '2026-12-05',
        clicks: 3,
        impressions: 30,
      });
      const { urls } = await tool('onpage_important_urls');
      expect(urls).toEqual([
        expect.objectContaining({ clicks: 3, keyEvents: 'not measured' }),
      ]);
    });

    it('is checked in the same run once a property is found', async () => {
      client.listAccountSummaries = async () => [
        {
          account: 'A',
          displayName: 'A',
          property: 'properties/7',
          propertyDisplayName: 'Example',
          webStreamDefaultUri: 'https://example.com',
        },
      ];
      await sync();
      expect(asked[0]!.property).toBe('properties/7');
      expect(status()).toBe('not_tracked');
    });
  });

  describe('the daily check', () => {
    beforeEach(() => crawled({ '/': [PHONE] }));

    it('asks GA4 once a day', async () => {
      await sync();
      await sync();
      expect(asked).toHaveLength(1);
      jest.setSystemTime(TOMORROW);
      await sync();
      expect(asked).toHaveLength(2);
    });

    it('asks again the same day when another property is linked', async () => {
      await sync();
      store.patch('instances', scope.instanceId, {
        settings: { ga4Property: 'properties/2' },
      });
      await sync();
      expect(asked.map((a) => a.property)).toEqual(['properties/1', 'properties/2']);
    });

    it('keeps the last answer and still pulls sessions when the event report fails, and reports it', async () => {
      events = [{ name: 'generate_lead', count: 1, keyEvents: 1 }];
      await sync();
      client.runEventReport = async () => {
        throw new Error('quota');
      };
      const pull = jest.spyOn(client, 'runLandingPageReport');
      jest.setSystemTime(TOMORROW);
      await expect(sync()).rejects.toThrow('quota');
      expect(status()).toBe('tracked');
      expect(pull).toHaveBeenCalled();
    });

    it('does not trust an answer older than a week', async () => {
      events = [{ name: 'generate_lead', count: 1, keyEvents: 1 }];
      await sync();
      jest.setSystemTime(new Date('2026-12-17T11:00:00'));
      expect(status()).toBe('tracked');
      jest.setSystemTime(new Date('2026-12-17T13:00:00'));
      expect(status()).toBe('not_checked');
    });

    it('does not use the answer of one property for another', async () => {
      events = [{ name: 'generate_lead', count: 1, keyEvents: 1 }];
      await sync();
      client.runEventReport = async () => {
        throw new Error('forbidden');
      };
      store.patch('instances', scope.instanceId, {
        settings: { ga4Property: 'properties/2' },
      });
      await expect(sync()).rejects.toThrow('forbidden');
      expect(status()).toBe('not_checked');
      const { rows } = await tool('analytics_query');
      expect(rows).toEqual([
        expect.objectContaining({ keyEventsTotal: 'not measured' }),
      ]);
    });
  });

  it('says it has not been checked before the first run', async () => {
    const report = await tool('lead_tracking_report');
    expect(report).toMatchObject({ status: 'not_checked', checkedAt: null });
    expect(report.message).toContain('no recent check');
  });

  it('keeps two sites apart', async () => {
    addInstance('ins-2', { ga4Property: 'properties/2' });
    crawled({ '/': [PHONE] });
    crawled({ '/': [] }, 'crawl-2', 'ins-2');
    await sync();
    expect(findings().map((f) => (f as unknown as { instanceId: string }).instanceId)).toEqual(['ins-1']);
    expect(findings()[0]!.crawlId).toBe('crawl-1');
    expect((await tool('lead_tracking_report', 'ins-2')).status).toBe('no_lead_actions');
    expect((await tool('lead_tracking_report')).status).toBe('not_tracked');
  });

  describe('a crawl', () => {
    const serve = (body: string): void => {
      jest.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
        if (String(url) === 'https://www.example.com/') {
          return new Response('', {
            status: 301,
            headers: { location: 'https://example.com/' },
          });
        }
        return String(url) === 'https://example.com/'
          ? new Response(
              `<html><head><title>Home</title><meta name="description" content="d"></head><body>${body}</body></html>`,
            )
          : new Response('', { status: 404 });
      });
    };

    it('raises the finding by itself when GA4 was already asked', async () => {
      await sync();
      expect(findings()).toEqual([]);
      serve('<a href="tel:+15550100">Call</a>');
      const result = await tool('crawl_run');
      expect(result.leadTracking).toContain('This site has phone links');
      expect(findings()).toEqual([
        expect.objectContaining({
          category: 'lead-tracking-missing',
          state: 'open',
          url: 'https://example.com',
          crawlId: result.crawlId,
        }),
      ]);
    });

    it('does not count the finding as fixed, or lose it', async () => {
      crawled({ '/': [PHONE] });
      await sync();
      serve('<a href="tel:+15550100">Call</a>');
      const result = await tool('crawl_run');
      expect(result.resolvedFindings).toBe(0);
      expect(findings()).toEqual([
        expect.objectContaining({ state: 'open', firstSeenCrawlId: 'crawl-1' }),
      ]);
    });
  });
});
