import { SDK_VERSION } from '../../core/sdk';
import seoPack from './index';
import { SEO_DISCOVERY_TASK_SLUG, SEO_SECTION_3_TASK_SLUGS } from './seed-catalog';

describe('seo pack (AC-1)', () => {
  it('registers a valid pack with section 3 seed tasks and contract', () => {
    expect(seoPack.sdkVersion).toBe(SDK_VERSION);
    const pack = seoPack;
    expect(pack.manifest.id).toBe('seo');
    expect(pack.manifest.requires.git).toBe(true);
    expect(pack.manifest.requires.capabilities).toEqual(
      expect.arrayContaining(['browser', 'mail', 'git']),
    );
    const google = pack.manifest.requires.connections?.find(
      (c) => c.provider === 'google',
    );
    expect(google?.scopes).toEqual(
      expect.arrayContaining([
        'https://www.googleapis.com/auth/webmasters',
        'https://www.googleapis.com/auth/analytics.readonly',
      ]),
    );
    expect(pack.manifest.blockedUrlPatterns).toEqual(
      expect.arrayContaining(['https://www.google.com/search*']),
    );

    expect(pack.budgets).toHaveLength(4);
    expect(pack.actionTypes).toHaveLength(5);
    expect(pack.discoveryTask?.taskSlug).toBe(SEO_DISCOVERY_TASK_SLUG);

    const slugs = new Set((pack.seedTasks ?? []).map((t) => t.slug));
    for (const slug of SEO_SECTION_3_TASK_SLUGS) {
      expect(slugs.has(slug)).toBe(true);
    }
    expect(slugs.has(SEO_DISCOVERY_TASK_SLUG)).toBe(true);
    expect(pack.summaryProviders).toHaveLength(6);
    expect(pack.tools?.map((t) => t.name)).toEqual(
      expect.arrayContaining([
        'crawl.run',
        'crawl.diff',
        'findings.list',
        'leadTracking.report',
        'index.report',
        'index.decide',
        'index.request',
        'newpage.gaps',
        'newpage.intentCheck',
        'links.snapshot',
        'links.diff',
        'directory.qualify',
        'mentions.find',
        'outreach.draft',
        'directory.submitDraft',
      ]),
    );
    expect(pack.actionExecutors?.length).toBeGreaterThanOrEqual(1);
    expect(pack.seedViews?.some((v) => v.slug === 'technical-findings')).toBe(
      true,
    );
  });
});