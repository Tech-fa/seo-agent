import type { PackGuardContext } from '../../core/sdk';
import { exampleDiscoveryProfile } from './discovery';
import {
  inspectSeoGuard,
  SEO_GUARD_RULE_IDS,
  seoGuardAllowsChange,
} from './guard';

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

    const rankings = [
      {
        body: {
          page: '/about',
          date: new Date().toISOString().slice(0, 10),
          impressions: 50,
        },
      },
    ];
    const urlProfile = exampleDiscoveryProfile();
    urlProfile.pages = [{ path: '/about', sourceFiles: ['src/main.ts'] }];
    urlProfile.sources.titles = ['src/main.ts'];
    expect(
      inspectSeoGuard(
        ctx("--- a/src/main.ts\n+++ b/src/main.ts\n-  { path: '/about', component: About,\n+  { path: '/about-us', component: About,", {
          entries: [{ path: 'src/main.ts', change: 'modified' }],
          instanceProfile: { seoDiscovery: { value: urlProfile } },
          guardSupplement: { rankings },
        }),
      )?.ruleId,
    ).toBe(SEO_GUARD_RULE_IDS.urlImpressions);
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