import { SDK_VERSION } from '../../core/sdk';
import { validateAgentPack } from '../../core/agents/pack-validator';
import seoPack from './index';
import { SEO_DISCOVERY_TASK_SLUG, SEO_SECTION_3_TASK_SLUGS } from './seed-catalog';

describe('seo pack (AC-1)', () => {
  it('passes the registry validator, so the platform does not disable it', () => {
    const result = validateAgentPack(seoPack) as { ok: boolean; problems?: string[] };
    expect(result.problems ?? []).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('only lists seo tools in seed tasks that the pack defines', () => {
    const defined = new Set((seoPack.tools ?? []).map((tool) => `seo.${tool.name}`));
    const missing = (seoPack.seedTasks ?? []).flatMap((task) =>
      (task.allowedTools ?? [])
        .filter((name) => name.startsWith('seo.') && !defined.has(name))
        .map((name) => `${task.slug}: ${name}`),
    );
    expect(missing).toEqual([]);
  });

  it('lets at least one seed task use each tool that changes something', () => {
    // An agent gets only the tools its task lists, so any other tool cannot be used.
    const allowed = new Set((seoPack.seedTasks ?? []).flatMap((task) => task.allowedTools ?? []));
    const unused = (seoPack.tools ?? [])
      .filter((tool) => !tool.readOnly)
      .map((tool) => `seo.${tool.name}`)
      .filter((name) => !allowed.has(name));
    expect(unused).toEqual([]);
  });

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
    expect(pack.actionTypes).toHaveLength(6);
    expect(pack.discoveryTask?.taskSlug).toBe(SEO_DISCOVERY_TASK_SLUG);

    const slugs = new Set((pack.seedTasks ?? []).map((t) => t.slug));
    for (const slug of SEO_SECTION_3_TASK_SLUGS) {
      expect(slugs.has(slug)).toBe(true);
    }
    expect(slugs.has(SEO_DISCOVERY_TASK_SLUG)).toBe(true);
    expect(pack.summaryProviders).toHaveLength(6);
    expect(pack.tools?.map((t) => t.name)).toEqual(
      expect.arrayContaining([
        'crawl_run',
        'crawl_diff',
        'findings_list',
        'lead_tracking_report',
        'index_report',
        'index_decide',
        'index_request',
        'rankings_declines',
        'search_devices',
        'search_countries',
        'search_appearance',
        'search_images',
        'search_brand_split',
        'search_close_to_top',
        'search_canonicals',
        'newpage_gaps',
        'newpage_intent_check',
        'newpage_proof',
        'newpage_ask_owner',
        'links_snapshot',
        'links_diff',
        'directory_qualify',
        'mentions_find',
        'outreach_draft',
        'directory_submit_draft',
      ]),
    );
    expect(pack.actionExecutors?.length).toBeGreaterThanOrEqual(1);
    expect(pack.seedViews?.some((v) => v.slug === 'technical-findings')).toBe(
      true,
    );
  });
});