import type { PackGuardContext } from '../../core/sdk';
import { SqliteStore } from '../../core/store/sqlite-store';
import { StoreService } from '../../core/store/store.service';
import { exampleDiscoveryProfile } from './discovery';
import {
  inspectSeoGuard,
  SEO_GUARD_RULE_IDS,
  seoGuardAllowsChange,
} from './guard';
import { addDays, formatIsoDate } from './search-console/dates';
import { storeTotals } from './search-console/totals';

function ctx(
  diff: string,
  extra: Partial<PackGuardContext> = {},
): PackGuardContext {
  return {
    workspacePath: '/tmp/site',
    diff,
    ...extra,
  };
}

function profileCtx(diff: string, patch?: Partial<PackGuardContext>): PackGuardContext {
  const profile = exampleDiscoveryProfile();
  profile.pages = [
    { path: '/about', sourceFiles: ['about.html'] },
    { path: '/blog/post', sourceFiles: ['src/pages/post.vue'], dynamic: true },
  ];
  profile.sources = {
    titles: ['about.html', 'src/pages/post.vue'],
    meta: ['about.html', 'src/pages/post.vue'],
    canonical: ['about.html'],
    jsonld: ['about.html'],
    links: ['about.html'],
    sitemap: ['public/sitemap.xml'],
  };
  return ctx(diff, {
    instanceProfile: { seoDiscovery: { value: profile } },
    ...patch,
  });
}

describe('seo guard (AC-2)', () => {
  it('refuses forbidden diffs with the matching rule id', () => {
    expect(inspectSeoGuard(ctx('+++ b/robots.txt\n+Disallow: /'))?.ruleId).toBe(
      SEO_GUARD_RULE_IDS.robots,
    );
    expect(
      inspectSeoGuard(ctx('+  <meta name="robots" content="noindex">'))?.ruleId,
    ).toBe(SEO_GUARD_RULE_IDS.noindex);
    expect(
      inspectSeoGuard(
        ctx('', {
          entries: [{ path: 'about.html', change: 'deleted' }],
        }),
      )?.ruleId,
    ).toBe(SEO_GUARD_RULE_IDS.pageDelete);
    expect(
      inspectSeoGuard(
        ctx('--- a/public/sitemap.xml\n-<loc>https://example.com/about</loc>'),
      )?.ruleId,
    ).toBe(SEO_GUARD_RULE_IDS.sitemapRemove);
    expect(
      inspectSeoGuard(ctx('-<link rel="canonical" href="https://example.com/a">'))?.ruleId,
    ).toBe(SEO_GUARD_RULE_IDS.canonical);
    expect(
      inspectSeoGuard(ctx('+++ b/vercel.json\n+  "redirects": [{ "source": "/a", "destination": "/b" }]'))?.ruleId,
    ).toBe(SEO_GUARD_RULE_IDS.redirect);
    expect(
      inspectSeoGuard(ctx('+++ b/public/_redirects\n+/old /new 301'))?.ruleId,
    ).toBe(SEO_GUARD_RULE_IDS.redirect);
    expect(
      inspectSeoGuard(
        profileCtx('+++ b/config/other.txt\n+noise', {
          entries: [{ path: 'config/other.txt', change: 'modified' }],
        }),
      )?.ruleId,
    ).toBe(SEO_GUARD_RULE_IDS.outsideSources);
  });

  it('allows safe on-page edits and new pages', () => {
    const base = profileCtx('', {});
    const profile = (base.instanceProfile!.seoDiscovery!.value ??
      {}) as ReturnType<typeof exampleDiscoveryProfile>;
    profile.pages.push({ path: '/new', sourceFiles: ['new.html'] });
    profile.sources.titles.push('new.html');
    const withNew = (diff: string, path: string) =>
      ctx(diff, {
        instanceProfile: { seoDiscovery: { value: profile } },
        entries: [{ path, change: path === 'new.html' ? 'added' : 'modified' }],
      });

    const cases: [string, string][] = [
      ['+++ b/about.html\n+<title>Better About</title>', 'about.html'],
      ['+++ b/about.html\n+<meta name="description" content="About us">', 'about.html'],
      [
        '+++ b/about.html\n+<script type="application/ld+json">{"@type":"Organization"}</script>',
        'about.html',
      ],
      ['+++ b/about.html\n+<a href="/contact">Contact</a>', 'about.html'],
      ['+++ b/new.html\n+<html><body>New page</body></html>', 'new.html'],
    ];
    for (const [diff, path] of cases) {
      expect(seoGuardAllowsChange(withNew(diff, path))).toBe(true);
    }
  });
});

describe('the guard for changed page URLs', () => {
  const daysAgo = (days: number): string => formatIsoDate(addDays(new Date(), -days));
  let sqlite: SqliteStore;
  let store: StoreService;

  beforeEach(() => {
    sqlite = new SqliteStore(':memory:');
    store = new StoreService();
    store.attachForTests(sqlite);
  });

  afterEach(() => sqlite.close());

  const putQueryRow = (page: string, date = daysAgo(10), instanceId = 'i'): void => {
    store.put('seo_rankings', { workspaceId: 'w', instanceId, page, query: 'q', date, impressions: 50 });
  };
  const putPageTotal = (page: string, date: string): void => {
    const figures = { clicks: 0, impressions: 50, ctr: 0, position: 8 };
    storeTotals(store, {
      instanceId: 'i', workspaceId: 'w', property: 'sc-domain:example.com', startDate: daysAgo(480),
      pageRows: [{ keys: [page, date], ...figures }],
      siteRows: [{ keys: [date], ...figures }],
    });
  };
  /** The site is https://example.com. */
  const refusedRule = (path = '/about'): string | undefined => {
    const profile = exampleDiscoveryProfile();
    profile.pages = [{ path, sourceFiles: ['src/main.ts'] }];
    profile.sources.titles = ['src/main.ts'];
    return inspectSeoGuard(
      ctx(`--- a/src/main.ts\n+++ b/src/main.ts\n-  { path: '${path}' },\n+  { path: '/moved' },`, {
        entries: [{ path: 'src/main.ts', change: 'modified' }],
        instanceProfile: { seoDiscovery: { value: profile } },
        guardSupplement: { searchData: { store, instanceId: 'i' } },
      }),
    )?.ruleId;
  };

  it('refuses for a page that Search Console names by its whole address', () => {
    putQueryRow('https://example.com/about');
    expect(refusedRule()).toBe(SEO_GUARD_RULE_IDS.urlImpressions);
  });

  it('refuses when only the stored address ends with a slash', () => {
    putQueryRow('https://example.com/about/');
    expect(refusedRule('/about')).toBe(SEO_GUARD_RULE_IDS.urlImpressions);
  });

  it('refuses when only the path in the profile ends with a slash', () => {
    putQueryRow('https://example.com/about');
    expect(refusedRule('/about/')).toBe(SEO_GUARD_RULE_IDS.urlImpressions);
  });

  it('refuses for the home page', () => {
    putQueryRow('https://example.com/');
    expect(refusedRule('/')).toBe(SEO_GUARD_RULE_IDS.urlImpressions);
  });

  it('refuses for the www form of the host', () => {
    putQueryRow('https://www.example.com/about');
    expect(refusedRule()).toBe(SEO_GUARD_RULE_IDS.urlImpressions);
  });

  it('refuses for a page whose queries Google does not name', () => {
    putPageTotal('https://example.com/about', daysAgo(10));
    expect(refusedRule()).toBe(SEO_GUARD_RULE_IDS.urlImpressions);
  });

  it('allows it for the same path on another host', () => {
    putQueryRow('https://blog.example.com/about');
    expect(refusedRule()).toBeUndefined();
  });

  it('allows it when only another page has impressions', () => {
    putQueryRow('https://example.com/about/team');
    expect(refusedRule()).toBeUndefined();
  });

  it('allows it when the query rows are older than 90 days', () => {
    putQueryRow('https://example.com/about', daysAgo(91));
    expect(refusedRule()).toBeUndefined();
  });

  it('allows it when the page totals are older than 90 days', () => {
    putPageTotal('https://example.com/about', daysAgo(91));
    expect(refusedRule()).toBeUndefined();
  });

  it('does not read the rows of another agent', () => {
    putQueryRow('https://example.com/about', daysAgo(10), 'other');
    expect(refusedRule()).toBeUndefined();
  });
});
