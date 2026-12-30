import type { PackJobContext } from '../src/core/sdk';
import { AgentsService } from '../src/core/agents/agents.service';
import { SqliteStore } from '../src/core/store/sqlite-store';
import { StoreService } from '../src/core/store/store.service';
import { executeViewQuery } from '../src/core/views/query-executor';
import { validateViewCollections, validateViewStructure } from '../src/core/views/view.schema';
import type { ViewWidget, ViewWriteInput } from '../src/core/views/view.types';
import seoPack from '../src/agents/seo';
import { aiVisibilitySeedView } from '../src/agents/seo/ai-visibility-view';
import { AI_SOURCE_PATTERN, assistantFor } from '../src/agents/seo/analytics/ai-assistants';
import { pullAiVisits } from '../src/agents/seo/analytics/ai-visits';
import { runGa4AnalyticsJob } from '../src/agents/seo/analytics';
import { createGa4Client } from '../src/agents/seo/analytics/ga4-client';
import type { AiSourceClient } from '../src/agents/seo/analytics/types';
import { AI_CRAWLERS, checkAiCrawlers, type AiCrawlerAccess } from '../src/agents/seo/crawl/ai-crawlers';
import { runSeoCrawl } from '../src/agents/seo/crawl/crawler';
import { loadPreviousFindings, persistCrawlResult } from '../src/agents/seo/crawl/persist';
import type { CrawlResult } from '../src/agents/seo/crawl/types';

const google = { runReport: jest.fn() };
jest.mock('googleapis', () => ({
  google: { analyticsdata: () => ({ properties: { runReport: (p: unknown) => google.runReport(p) } }) },
}));

const SITE = 'https://acme.example';
const PAGES = [`${SITE}/`, `${SITE}/blog/a`, `${SITE}/blog/b`];

describe('AI visibility', () => {
  let store: StoreService;
  beforeEach(() => {
    store = new StoreService();
    store.attachForTests(new SqliteStore(':memory:'));
  });

  describe('crawlers in robots.txt', () => {
    const check = (body: string, status = 200): Map<string, AiCrawlerAccess> =>
      new Map(
        checkAiCrawlers({ robots: { status, body }, urls: PAGES, checkedAt: 'now' }).map((row) => [row.crawler, row]),
      );

    it('tells allowed, blocked, partly blocked and unlisted crawlers apart', () => {
      const rows = check(
        'User-agent: GPTBot\nDisallow: /\n\nUser-agent: OAI-SearchBot\nAllow: /\n\nUser-agent: PerplexityBot\nDisallow: /blog/',
      );
      expect(rows.get('GPTBot')).toEqual({
        crawler: 'GPTBot', provider: 'OpenAI', use: 'Model training', access: 'Blocked',
        blockedPages: 3, checkedPages: 3, rules: 'Listed by name', note: '', checkedAt: 'now',
      });
      expect(rows.get('OAI-SearchBot')).toMatchObject({
        use: 'Search and answers', access: 'Allowed', blockedPages: 0, rules: 'Listed by name',
      });
      expect(rows.get('PerplexityBot')).toMatchObject({ access: 'Partly blocked', blockedPages: 2 });
      expect(rows.get('ClaudeBot')).toMatchObject({ access: 'Allowed', checkedPages: 3, rules: 'Not listed' });
    });

    it('uses the rules for all crawlers when one is not listed', () => {
      const rows = check('User-agent: *\nDisallow: /\nUser-agent: ClaudeBot\nDisallow:');
      expect(rows.get('GPTBot')).toMatchObject({
        access: 'Blocked', rules: 'Not listed, follows the rules for all crawlers',
      });
      expect(rows.get('ClaudeBot')).toMatchObject({ access: 'Allowed', rules: 'Listed by name' });
    });

    it('gives Applebot the rules for Googlebot, and only Applebot', () => {
      const text = 'User-agent: Googlebot\nDisallow: /blog\nUser-agent: *\nDisallow: /';
      const rows = check(text);
      expect(rows.get('Applebot')).toMatchObject({
        access: 'Partly blocked', rules: 'Not listed, follows the rules for Googlebot',
      });
      expect(rows.get('Applebot-Extended')).toMatchObject({ access: 'Blocked' });
      expect(rows.get('Google-Extended')).toMatchObject({ access: 'Blocked' });
      expect(check(`${text}\nUser-agent: Applebot\nAllow: /`).get('Applebot')).toMatchObject({ access: 'Allowed' });
    });

    it('reads no file as no rules, and an error as unknown', () => {
      const body = 'User-agent: *\nDisallow: /';
      for (const status of [404, 403]) {
        expect([...check(body, status).values()].every(({ access }) => access === 'Allowed')).toBe(true);
      }
      for (const status of [500, 503, 429]) {
        const rows = [...check(body, status).values()];
        expect(rows).toHaveLength(AI_CRAWLERS.length);
        expect(rows.every((row) => row.access === 'Unknown' && row.rules.includes(String(status)))).toBe(true);
      }
    });

    it('lists each crawler once, in one of the two groups', () => {
      const names = AI_CRAWLERS.map(({ crawler }) => crawler);
      expect(new Set(names).size).toBe(names.length);
      const training = AI_CRAWLERS.filter(({ use }) => use === 'Model training').map(({ crawler }) => crawler);
      expect(training).toEqual([
        'GPTBot', 'ClaudeBot', 'Google-Extended', 'Applebot-Extended', 'meta-externalagent', 'Amazonbot', 'MistralAI-Training',
      ]);
    });
  });

  describe('the crawl', () => {
    const crawl = async (robots: string, status = 200): Promise<CrawlResult> => {
      const html = '<title>Home</title><meta name="description" content="d"><a href="/blog/a">a</a><a href="https://else.example/">x</a>';
      const result = await runSeoCrawl({
        domain: SITE,
        previousFindings: loadPreviousFindings(store),
        politeness: { requestsPerSecond: 1000 },
        deps: {
          fetch: async (url) => {
            const isRobots = url.endsWith('/robots.txt');
            const isPage = !isRobots && !url.endsWith('.xml');
            return {
              url, finalUrl: url, headers: {}, redirectChain: [url],
              status: isRobots ? status : isPage ? 200 : 404,
              body: isRobots ? robots : isPage ? html.replace('Home', url) : '',
            };
          },
        },
      });
      persistCrawlResult(store, result);
      return result;
    };
    const open = (): Record<string, unknown>[] =>
      loadPreviousFindings(store).filter(({ category, state }) => category === 'robots' && state === 'open') as never;

    it('stores the access of the last crawl, also for pages it may not read itself', async () => {
      await crawl('');
      const result = await crawl('User-agent: *\nDisallow: /blog\nUser-agent: GPTBot\nDisallow: /blog/a');
      expect(result.pages.map(({ url }) => url)).toEqual([`${SITE}/`]);
      const rows = store.find('seo_ai_crawlers', {});
      expect(rows).toHaveLength(AI_CRAWLERS.length);
      expect(rows.find(({ crawler }) => crawler === 'GPTBot')).toMatchObject({
        access: 'Partly blocked', blockedPages: 1, checkedPages: 2, checkedAt: result.crawl.startedAt,
      });
    });

    it('adds one recommendation for blocked search and answer crawlers', async () => {
      await crawl(
        ['OAI-SearchBot', 'Claude-User', 'GPTBot', 'ChatGPT-User']
          .map((name) => `User-agent: ${name}\nDisallow: /`)
          .concat('User-agent: PerplexityBot\nDisallow: /blog')
          .join('\n'),
      );
      expect(open()).toEqual([
        expect.objectContaining({
          url: `${SITE}/robots.txt`, severity: 'low', recommendation: true,
          evidence: expect.objectContaining({ blockedCrawlers: ['OAI-SearchBot (OpenAI)', 'Claude-User (Anthropic)'] }),
        }),
      ]);
      // An error does not mean that it is solved.
      const first = open()[0]!.firstSeenCrawlId;
      await crawl('', 503);
      expect(open()).toEqual([expect.objectContaining({ firstSeenCrawlId: first })]);
      await crawl('User-agent: GPTBot\nDisallow: /');
      expect(open()).toEqual([]);
      await crawl('', 503);
      expect(open()).toEqual([]);
    });
  });

  describe('referral sources', () => {
    it.each([
      ['chatgpt.com', 'referral', 'ChatGPT'],
      ['chat.openai.com', 'referral', 'ChatGPT'],
      ['ChatGPT.com', '(not set)', 'ChatGPT'],
      ['chatgpt', 'referral', 'ChatGPT'],
      ['www.perplexity.ai', 'referral', 'Perplexity'],
      ['https://www.perplexity.ai/search?q=a', 'referral', 'Perplexity'],
      ['gemini.google.com', 'referral', 'Gemini'],
      ['bard.google.com', 'referral', 'Gemini'],
      ['claude.ai', 'referral', 'Claude'],
      ['copilot.microsoft.com', 'referral', 'Copilot'],
      ['grok.com', 'referral', 'Grok'],
      ['chat.deepseek.com', 'referral', 'DeepSeek'],
      ['gemini', 'ai-assistant', 'Gemini'],
      ['new-bot.example', 'AI-Assistant', 'new-bot.example'],
      ['', 'ai-assistant', 'Unknown'],
      ['google', 'organic', null],
      ['bing', 'organic', null],
      ['google.com', 'referral', null],
      ['microsoft.com', 'referral', null],
      ['openai.com', 'referral', null],
      ['gemini', 'newsletter', null],
      ['claude', 'email', null],
      ['gemini.com', 'referral', null],
      ['notchatgpt.com', 'referral', null],
      ['chatgpt.com.spam.example', 'referral', null],
      ['(direct)', '(none)', null],
      ['', '', null],
    ])('%s / %s: %s', (source, medium, assistant) => {
      expect(assistantFor(source, medium)).toBe(assistant);
      if (assistant && medium.toLowerCase() !== 'ai-assistant') {
        // GA4 has to send the row, and its match ignores case.
        expect(new RegExp(AI_SOURCE_PATTERN, 'i').test(source)).toBe(true);
      }
    });
  });

  describe('visits', () => {
    type Row = Awaited<ReturnType<AiSourceClient['runAiSourceReport']>>[number];
    const row = (date: string, page: string, source: string, sessions: number, keyEvents = 0, medium = 'referral'): Row => ({
      date, landingPagePlusQueryString: page, source, medium, sessions, keyEvents,
    });
    // Data through 2026-12-20, so the last 28 days start on 2026-11-23.
    const NOW = new Date('2026-12-23T12:00:00');
    let asked: { startDate: string; endDate: string; property: string }[];
    const pull = async (rows: Row[], now = NOW, property = 'properties/1', instanceId = 'i'): Promise<void> => {
      asked = [];
      await pullAiVisits(
        { runAiSourceReport: async (input) => { asked.push(input); return rows; } },
        store,
        { instanceId, workspaceId: 'w', property, domainValue: 'acme.example', now },
      );
    };
    const agents = (): AgentsService => {
      const service = new AgentsService(store);
      service.registerPackForTests(seoPack);
      return service;
    };
    const widgets = (aiVisibilitySeedView.body as { widgets: ViewWidget[] }).widgets;
    const table = (title: string): Record<string, unknown>[] =>
      executeViewQuery(store, {
        workspaceId: 'w', instanceId: 'i', kindId: 'seo', agents: agents(),
        query: widgets.find((widget) => widget.title === title)!.query!,
      });

    it('adds up the same page and assistant, and leaves other sources out', async () => {
      await pull([
        row('2026-12-20', '/Blog/a/?utm_source=chatgpt.com', 'chatgpt.com', 3, 1),
        row('2026-12-20', '/Blog/a', 'chat.openai.com', 2, 0.5),
        row('2026-12-19', '/Blog/a', 'chatgpt.com', 4),
        row('2026-12-20', '/Blog/a', 'perplexity.ai', 1),
        row('2026-12-20', '(not set)', 'claude.ai', 1),
        row('2026-12-20', '', 'claude.ai', 1),
        row('2026-12-20', '/', 'claude.ai', 1),
        row('2026-12-20', '/Blog/a', 'gemini.com', 100),
      ]);
      expect(asked).toEqual([{ property: 'properties/1', startDate: '2025-08-23', endDate: '2026-12-20' }]);
      const days = store.find('seo_ai_visit_days', {});
      expect(days).toHaveLength(5);
      expect(days).toContainEqual(
        expect.objectContaining({ workspaceId: 'w', instanceId: 'i', page: '/Blog/a', assistant: 'ChatGPT', date: '2026-12-20', sessions: 5, keyEvents: 1.5 }),
      );
      expect(table('Visits by AI assistant')).toEqual([
        { assistant: 'ChatGPT', sessions: 9, keyEvents: 1.5 },
        { assistant: 'Claude', sessions: 3, keyEvents: 0 },
        { assistant: 'Perplexity', sessions: 1, keyEvents: 0 },
      ]);
      expect(table('Visits from AI assistants by landing page')).toEqual([
        { page: '/Blog/a', sessions: 10, keyEvents: 1.5 },
        { page: '(not set)', sessions: 2, keyEvents: 0 },
        { page: '/', sessions: 1, keyEvents: 0 },
      ]);
    });

    it('shows only the last 28 days', async () => {
      await pull([row('2026-11-22', '/a', 'claude.ai', 100), row('2026-11-23', '/a', 'claude.ai', 1), row('2026-12-20', '/a', 'claude.ai', 2)]);
      expect(table('Visits by AI assistant')).toEqual([{ assistant: 'Claude', sessions: 3, keyEvents: 0 }]);
      expect(store.count('seo_ai_visit_days', {})).toBe(3);
    });

    it('replaces the last days at the next pull, also a row that disappeared', async () => {
      await pull([row('2026-12-16', '/a', 'claude.ai', 1), row('2026-12-17', '/gone', 'claude.ai', 5), row('2026-12-18', '/a', 'claude.ai', 2)]);
      await pull([row('2026-12-18', '/a', 'claude.ai', 3)], new Date('2026-12-24T12:00:00'));
      expect(asked[0]).toMatchObject({ startDate: '2026-12-17', endDate: '2026-12-21' });
      expect(store.find('seo_ai_visit_days', {}).map(({ date, sessions }) => [date, sessions]).sort()).toEqual([
        ['2026-12-16', 1], ['2026-12-18', 3],
      ]);
      expect(table('Visits from AI assistants by landing page')).toEqual([{ page: '/a', sessions: 4, keyEvents: 0 }]);
    });

    it('starts again for another property, and leaves other agents alone', async () => {
      await pull([row('2026-12-01', '/a', 'claude.ai', 1)], NOW, 'properties/1', 'other');
      await pull([row('2026-12-01', '/a', 'claude.ai', 1)]);
      await pull([row('2026-12-02', '/b', 'claude.ai', 2)], NOW, 'properties/2');
      expect(asked[0]!.startDate).toBe('2025-08-23');
      for (const collection of ['seo_ai_visit_days', 'seo_ai_visits']) {
        expect(store.find(collection, { instanceId: 'i' })).toEqual([expect.objectContaining({ page: '/b' })]);
        expect(store.find(collection, { instanceId: 'other' })).toEqual([expect.objectContaining({ page: '/a' })]);
      }
    });

    const connections = { getClient: async () => ({}), request: (fn: () => unknown) => fn() };
    const ga4Row = (values: string[], metrics: string[]) => ({
      dimensionValues: values.map((value) => ({ value })), metricValues: metrics.map((value) => ({ value })),
    });

    it('asks GA4 for source and medium, page after page', async () => {
      google.runReport.mockReset()
        .mockResolvedValueOnce({ data: { rowCount: 2, rows: [ga4Row(['20261201', '/a?x', 'chatgpt.com', 'referral'], ['3', '1'])] } })
        .mockResolvedValueOnce({ data: { rowCount: 2, rows: [ga4Row(['20261202', '/b', 'x', 'ai-assistant'], ['2', '0'])] } });
      const rows = await createGa4Client(connections as never).runAiSourceReport({ property: 'properties/1', startDate: 's', endDate: 'e' });
      expect(rows).toEqual([row('2026-12-01', '/a?x', 'chatgpt.com', 3, 1), row('2026-12-02', '/b', 'x', 2, 0, 'ai-assistant')]);
      const bodies = google.runReport.mock.calls.map(([params]) => params.requestBody);
      expect(bodies.map(({ offset }) => offset)).toEqual(['0', '1']);
      expect(bodies[0]).toMatchObject({
        dateRanges: [{ startDate: 's', endDate: 'e' }],
        dimensions: [{ name: 'date' }, { name: 'landingPagePlusQueryString' }, { name: 'sessionSource' }, { name: 'sessionMedium' }],
        metrics: [{ name: 'sessions' }, { name: 'keyEvents' }],
        limit: '100000',
      });
      expect(bodies[0].orderBys).toHaveLength(4);
      expect(bodies[0].dimensionFilter.orGroup.expressions).toEqual([
        { filter: { fieldName: 'sessionSource', stringFilter: { matchType: 'PARTIAL_REGEXP', value: AI_SOURCE_PATTERN } } },
        { filter: { fieldName: 'sessionMedium', stringFilter: { matchType: 'EXACT', value: 'ai-assistant' } } },
      ]);
    });

    it('is part of the daily GA4 job', async () => {
      store.put('instances', {
        id: 'i', workspaceId: 'w', kindId: 'seo', settings: { ga4Property: 'properties/1' }, state: { status: 'idle' },
        profile: { domain: { value: 'acme.example' } },
      });
      google.runReport.mockReset().mockImplementation(async ({ requestBody }) => ({
        data: requestBody.dimensions.length === 4
          ? { rowCount: 1, rows: [ga4Row([requestBody.dateRanges[0].endDate.replace(/-/g, ''), '/a', 'chatgpt.com', 'referral'], ['3', '1'])] }
          : {},
      }));
      await runGa4AnalyticsJob({ store, connections } as unknown as PackJobContext);
      expect(google.runReport).toHaveBeenCalledTimes(3);
      expect(table('Visits by AI assistant')).toEqual([{ assistant: 'ChatGPT', sessions: 3, keyEvents: 1 }]);
      await runGa4AnalyticsJob({ store, connections } as unknown as PackJobContext);
      expect(google.runReport).toHaveBeenCalledTimes(3);
    });

    it('come with the crawlers in one valid view, which says that they are too low', () => {
      const input = { title: aiVisibilitySeedView.title, widgets };
      expect(validateViewStructure(input)).toMatchObject({ ok: true });
      expect(validateViewCollections(input as ViewWriteInput, 'seo', agents())).toEqual([]);
      expect(seoPack.seedViews).toContain(aiVisibilitySeedView);
      const text = widgets.map(({ options }) => options?.content ?? '').join('\n');
      expect(text).toMatch(/numbers are too low.*arrive without a source/s);

      const rows = checkAiCrawlers({ robots: { status: 404, body: '' }, urls: PAGES, checkedAt: 'now' });
      rows.forEach((access) => store.put('seo_ai_crawlers', { ...access, workspaceId: 'w', instanceId: 'i' }));
      const search = table('AI search and answer crawlers');
      const training = table('AI model training crawlers');
      expect(training.map(({ crawler }) => crawler).slice(0, 3)).toEqual(['Amazonbot', 'ClaudeBot', 'Applebot-Extended']);
      expect(search.length + training.length).toBe(AI_CRAWLERS.length);
      const columns = widgets.find(({ title }) => title === 'AI model training crawlers')!.options!.columns as string[];
      expect(columns.every((column) => column in training[0]!)).toBe(true);
    });
  });
});
