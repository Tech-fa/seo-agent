import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PackToolContext } from '../src/core/sdk';
import { AgentsService } from '../src/core/agents/agents.service';
import type { ProposeOutcome } from '../src/core/git/git.types';
import { EventsService } from '../src/core/store/events.service';
import { SqliteStore } from '../src/core/store/sqlite-store';
import { StoreService } from '../src/core/store/store.service';
import seoPack from '../src/agents/seo';
import { exampleDiscoveryProfile } from '../src/agents/seo/discovery';
import { selectImportantUrls } from '../src/agents/seo/experience/important-urls';
import { SEO_GUARD_RULE_IDS } from '../src/agents/seo/guard';
import { addDays, formatIsoDate } from '../src/agents/seo/search-console/dates';
import { createBareOriginFixture } from './fixtures/git/repo-harness';
import { createGitServiceForTests } from './git-service-factory';
import { testPack } from './packs/test-pack';

jest.setTimeout(120_000);

/** One more than the highest limit there was: 100,000 in the tools, 50,000 in the guard. */
const OLD_ROWS = 100_001;
const A = 'https://acme.example/a';
const B = 'https://acme.example/b';
/** On the host of the example profile. */
const ABOUT = 'https://example.com/about';
const OLD_PAGE = 'https://acme.example/old';

describe('a site with more old ranking rows than the old limits', () => {
  let sqlite: SqliteStore;
  let store: StoreService;

  const put = (page: string, daysAgo: number, position: number, query = 'roof repair'): void => {
    store.put('seo_rankings', {
      workspaceId: 'w', instanceId: 'i', page, query,
      date: formatIsoDate(addDays(new Date(), -daysAgo)),
      clicks: 1, impressions: 20, ctr: 0.05, position,
    });
  };
  const run = async (name: string, input = {}): Promise<unknown> => {
    const tool = seoPack.tools!.find((candidate) => candidate.name === name)!;
    return tool.handler({ store, instanceId: 'i', workspaceId: 'w' } as unknown as PackToolContext, input);
  };

  beforeAll(() => {
    sqlite = new SqliteStore(':memory:');
    store = new StoreService();
    store.attachForTests(sqlite);
    store.transaction(() => {
      for (let i = 0; i < OLD_ROWS; i += 1) {
        put(OLD_PAGE, 420, 5, `query ${i}`);
      }
      // The best page changes every day.
      for (let daysAgo = 20; daysAgo > 10; daysAgo -= 1) {
        put(A, daysAgo, daysAgo % 2 ? 11 : 13);
        put(B, daysAgo, 12);
      }
      put(ABOUT, 10, 15);
      put('https://example.com/retired', 100, 15);
    });
    for (const finalUrl of [A, B]) {
      store.put('seo_pages', { instanceId: 'i', finalUrl, title: 'Home', h1s: [], headings: [], internalLinks: [], jsonLd: [] });
    }
  });

  it('lists the important pages of the last 28 days', async () => {
    expect(await run('onpage_important_urls')).toMatchObject({
      urls: [{ url: A, impressions: 200 }, { url: B, impressions: 200 }, { url: ABOUT, impressions: 20 }],
    });
  });

  it('counts the recent impressions of a page', async () => {
    expect(await run('onpage_ctr_gap', { url: A })).toMatchObject({
      impressions28d: 200,
      queries: [{ query: 'roof repair' }],
    });
  });

  it('finds pages to link from', async () => {
    expect(await run('onpage_link_candidates', { target: A })).toMatchObject({
      candidates: [{ url: B, impressions: 200, sharedQueries: ['roof repair'] }],
    });
  });

  it('finds two pages that compete now', async () => {
    expect(await run('onpage_cannibalization')).toMatchObject({
      pairs: [{ query: 'roof repair', alternatingDays: 9 }],
    });
  });

  it('finds gaps for new pages', async () => {
    expect(await run('newpage_gaps')).toMatchObject({
      gaps: [{ queries: ['roof repair'], impressions: 420 }],
    });
  });

  it('chooses the pages for the experience checks', () => {
    const urls = selectImportantUrls(store, 'i', 'acme.example');
    expect(urls).toEqual(expect.arrayContaining([A, B]));
    expect(urls).not.toContain(OLD_PAGE);
  });

  describe('the guard for changed page URLs', () => {
    const changeUrl = async (path: string): Promise<ProposeOutcome> => {
      const fx = createBareOriginFixture();
      try {
        const profile = exampleDiscoveryProfile();
        profile.pages = [{ path, sourceFiles: ['routes.ts'] }];
        profile.sources.titles = ['routes.ts'];
        store.put('instances', {
          id: 'i', workspaceId: 'w', kindId: 'seo', profile: { seoDiscovery: { value: profile } },
        });
        const agents = new AgentsService(store);
        agents.registerPackForTests({
          ...testPack,
          manifest: { ...testPack.manifest, id: 'seo' },
          guardRules: seoPack.guardRules!.filter(({ id }) => id === SEO_GUARD_RULE_IDS.urlImpressions),
        });
        const events = new EventsService();
        events.attachForTests(sqlite);
        const service = createGitServiceForTests(agents, events, store);
        const propose = (content: string): Promise<ProposeOutcome> => {
          writeFileSync(join(fx.cloneDir, 'routes.ts'), content);
          return service.propose({
            workspacePath: fx.cloneDir, originUrl: fx.originUrl, publishBranch: 'main', buildCommand: 'true',
            kindId: 'seo', taskId: 'seo.t', instanceId: 'i', workspaceId: 'w',
            summary: 'routes', changeKind: 'page', targets: [],
          });
        };
        expect(await propose(`{ path: '${path}' },\n`)).toMatchObject({ ok: true });
        return await propose("{ path: '/moved' },\n");
      } finally {
        fx.dispose();
      }
    };

    it('refuses for a page with recent impressions', async () => {
      expect(await changeUrl('/about')).toMatchObject({
        ok: false,
        refusal: { ruleId: `seo.${SEO_GUARD_RULE_IDS.urlImpressions}` },
      });
    });

    it('allows it for a page without impressions in the last 90 days', async () => {
      expect(await changeUrl('/retired')).toMatchObject({ ok: true });
    });
  });
});
