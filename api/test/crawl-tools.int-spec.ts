import type { PackToolContext } from '../src/core/sdk';
import { validateInstanceSettings } from '../src/core/instances/settings-validator';
import { SqliteStore } from '../src/core/store/sqlite-store';
import { StoreService } from '../src/core/store/store.service';
import { seoSettingsSchema } from '../src/agents/seo/settings-schema';
import { SEO_FINDINGS_COLLECTION } from '../src/agents/seo/crawl/persist';
import { seoCrawlTools } from '../src/agents/seo/crawl/tools';
import type { SeoFindingDocument } from '../src/agents/seo/crawl/types';

jest.mock('../src/agents/seo/crawl/resolve-host', () => ({
  resolveHost: async (hostname: string) => (hostname === 'planned.example' ? 'missing' : 'ok'),
}));

const HOME = `<html><head><title>T</title><meta name="description" content="d">
<link rel="canonical" href="https://planned.example/"></head></html>`;

describe('crawl tools and wrong domains', () => {
  let store: StoreService;
  let ctx: PackToolContext;

  const run = (name: string, input: Record<string, unknown> = {}): Promise<unknown> =>
    seoCrawlTools.find((tool) => tool.name === name)!.handler(ctx, input);
  const list = async (input: Record<string, unknown>): Promise<SeoFindingDocument[]> =>
    ((await run('findings_list', input)) as { findings: SeoFindingDocument[] }).findings;

  beforeEach(() => {
    store = new StoreService();
    store.attachForTests(new SqliteStore(':memory:'));
    store.put('instances', { id: 'i', settings: {} });
    ctx = {
      store,
      instanceId: 'i',
      workspaceId: 'w',
      profile: { domain: { value: 'www.acme.example' } },
    } as unknown as PackToolContext;
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === 'https://www.acme.example/') {
        return new Response(HOME);
      }
      return url === 'https://acme.example/'
        ? new Response(null, { status: 301, headers: { location: 'https://www.acme.example/' } })
        : new Response('', { status: 404 });
    });
  });
  afterEach(() => jest.restoreAllMocks());

  it('stores the finding until the owner accepts the host', async () => {
    expect(await run('crawl_run')).toMatchObject({
      newFindings: 1,
      domainProblems: [
        'high: 1 address uses planned.example (another host) and not https://www.acme.example. That host does not exist.',
      ],
    });
    expect(await list({ state: 'open' })).toEqual([
      expect.objectContaining({ category: 'wrong-domain', severity: 'high', recommendation: true }),
    ]);

    store.patch('instances', 'i', { settings: { acceptedHosts: ['planned.example'] } });
    expect(await run('crawl_run')).toMatchObject({ newFindings: 0, resolvedFindings: 1, domainProblems: [] });
    expect(await list({ state: 'open' })).toEqual([]);
    expect(await list({ category: 'wrong-domain' })).toMatchObject([{ state: 'fixed' }]);
  });

  it('keeps its answer short when there are many problems, worst first', async () => {
    const urls = Array.from({ length: 20 }, (_, i) => `<url><loc>https://host${i}.example/</loc></url>`);
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      return url.endsWith('/sitemap.xml')
        ? new Response(`<urlset>${urls.join('')}</urlset>`)
        : new Response(HOME);
    });
    const answer = (await run('crawl_run')) as { domainProblems: string[] };
    expect(answer.domainProblems).toHaveLength(9);
    expect(answer.domainProblems[0]).toMatch(/^high: .*planned/);
    expect(answer.domainProblems[8]).toBe('and 14 more');
    expect(JSON.stringify(answer).length).toBeLessThan(2000);
  });

  it('lists the worst findings first', async () => {
    ['low', 'high', 'medium', 'high'].forEach((severity, id) =>
      store.put(SEO_FINDINGS_COLLECTION, { id: String(id), severity }),
    );
    expect((await list({})).map(({ severity }) => severity)).toEqual(['high', 'high', 'medium', 'low']);
  });

  it('has a setting for accepted hosts', () => {
    const schema = seoSettingsSchema as unknown as Record<string, unknown>;
    expect(validateInstanceSettings(schema, {}).acceptedHosts).toEqual([]);
    expect(() => validateInstanceSettings(schema, { acceptedHosts: 'a.example' })).toThrow();
  });
});
