import { runSeoCrawl, type RunCrawlParams } from './crawler';
import { makeFinding } from './findings';
import type { CrawlResult } from './types';

const BARE = 'https://acme.example';
const WWW = 'https://www.acme.example';
const OTHER = 'https://new.example';

/** Each address gives a body, or leads to another address when it starts with "to ". */
type Web = Record<string, string>;

const page = (title: string, ...links: string[]): string =>
  `<title>${title}</title><meta name="description" content="d">${links.map((href) => `<a href="${href}">x</a>`).join('')}`;
const sitemap = (...urls: string[]): string =>
  `<urlset>${urls.map((url) => `<url><loc>${url}</loc></url>`).join('')}</urlset>`;

async function crawl(
  web: Web,
  params: Partial<RunCrawlParams> = {},
): Promise<CrawlResult & { asked: string[] }> {
  const asked: string[] = [];
  const result = await runSeoCrawl({
    domain: BARE,
    politeness: { requestsPerSecond: 100_000 },
    ...params,
    deps: {
      fetch: async (url) => {
        asked.push(url);
        const redirectChain = [url];
        let finalUrl = url;
        while (web[finalUrl]?.startsWith('to ')) {
          finalUrl = web[finalUrl]!.slice(3);
          redirectChain.push(finalUrl);
        }
        const body = web[finalUrl];
        return { url, finalUrl, status: body === undefined ? 404 : 200, headers: {}, body: body ?? '', redirectChain };
      },
      ...params.deps,
    },
  });
  return { ...result, asked };
}

const read = ({ pages }: CrawlResult): string[] => pages.map(({ finalUrl }) => finalUrl).sort();
const categories = ({ findings }: CrawlResult): string[] => findings.map(({ category }) => category);

describe('a home page that redirects to the other www form', () => {
  const site = (from: string, to: string): Web => ({
    [`${from}/`]: `to ${to}/`,
    [`${from}/robots.txt`]: 'User-agent: *\nDisallow: /a',
    [`${from}/sitemap.xml`]: sitemap(`${from}/old`),
    [`${to}/robots.txt`]: 'User-agent: *\nDisallow: /private',
    [`${to}/sitemap.xml`]: sitemap(`${to}/`, `${to}/listed`),
    [`${to}/`]: page('Home', '/a', '/private', `${OTHER}/`),
    [`${to}/a`]: page('A', '/', '/b'),
    [`${to}/b`]: page('B'),
    [`${to}/listed`]: page('Listed'),
    [`${to}/private`]: page('Private'),
  });

  it.each([
    ['www', BARE, WWW],
    ['no www', WWW, BARE],
  ])('crawls all pages of the host with %s, with its robots.txt and sitemap', async (_, from, to) => {
    const result = await crawl(site(from, to), { domain: from });
    expect(read(result)).toEqual([`${to}/`, `${to}/a`, `${to}/b`, `${to}/listed`]);
    expect(result.asked).not.toContain(`${to}/private`);
    expect(result.asked).not.toContain(`${from}/sitemap.xml`);
    expect(result.crawl).toMatchObject({ baseUrl: to, urlCount: 4 });
    // Only the profile is not right; the home page is not a duplicate of itself.
    expect(categories(result)).toEqual(['wrong-domain']);
  });

  it('checks the AI crawlers in the robots.txt of that host', async () => {
    const web = site(BARE, WWW);
    web[`${WWW}/robots.txt`] = 'User-agent: GPTBot\nDisallow: /';
    const { aiCrawlers } = await crawl(web);
    expect(aiCrawlers.find(({ crawler }) => crawler === 'GPTBot')).toMatchObject({
      access: 'Blocked',
      blocked: '5 of 5 pages',
    });
    expect(aiCrawlers.find(({ crawler }) => crawler === 'ClaudeBot')).toMatchObject({ access: 'Allowed' });
  });

  it('reads a page once when links and the sitemap still name the old form', async () => {
    const result = await crawl({
      [`${BARE}/`]: `to ${WWW}/`,
      [`${WWW}/sitemap.xml`]: sitemap(`${BARE}/a`),
      [`${WWW}/`]: page('Home', `${BARE}/a`, `${BARE}/b`, '/b'),
      [`${WWW}/a`]: page('A'),
      [`${WWW}/b`]: page('B'),
    });
    expect(read(result)).toEqual([`${WWW}/`, `${WWW}/a`, `${WWW}/b`]);
    expect(categories(result)).not.toContain('broken-internal-link');
  });

  it('does not call the home page a duplicate of itself when it leads on to a language', async () => {
    const result = await crawl({
      [`${BARE}/`]: `to ${WWW}/`,
      [`${WWW}/`]: `to ${WWW}/en/`,
      [`${WWW}/en/`]: page('Home', '/', '/en/a'),
      [`${WWW}/en/a`]: page('A'),
    });
    expect(read(result)).toContain(`${WWW}/en/a`);
    expect(categories(result)).not.toContain('duplicate-title');
  });

  it('keeps nothing of a home page that the robots.txt of that host forbids', async () => {
    const web = site(BARE, WWW);
    web[`${WWW}/robots.txt`] = 'User-agent: *\nDisallow: /';
    expect((await crawl(web)).pages).toEqual([]);
  });
});

describe('a home page that redirects to another domain', () => {
  const web: Web = {
    [`${BARE}/`]: `to ${OTHER}/`,
    [`${BARE}/sitemap.xml`]: sitemap(`${BARE}/a`),
    [`${BARE}/a`]: page('A'),
    [`${OTHER}/`]: page('New', '/b'),
    [`${OTHER}/b`]: page('B'),
  };

  it('stops with a finding and reads no other page', async () => {
    const result = await crawl(web);
    expect(result.asked).toEqual([`${BARE}/robots.txt`, `${BARE}/`]);
    expect(result.pages).toEqual([]);
    expect(result.findings).toEqual([
      expect.objectContaining({
        category: 'wrong-domain',
        severity: 'high',
        url: `${BARE}/`,
        recommendation: true,
        evidence: expect.objectContaining({
          host: 'new.example',
          summary:
            'The profile says the site is at acme.example, but its home page redirects to new.example. That is another domain, so the crawl stopped and did not check the site.',
        }),
      }),
    ]);
    expect(result.aiCrawlers[0]).toMatchObject({
      access: 'Unknown',
      rules: 'Not checked: the site redirects to new.example',
    });
  });

  it.each([
    ['the owner accepts that host', web, ['new.example']],
    ['that host gives an error', { [`${BARE}/`]: `to ${OTHER}/gone` }, []],
    ['it is a subdomain', { [`${BARE}/`]: 'to https://shop.acme.example/' }, []],
  ])('also says so when %s', async (_, site, acceptedHosts) => {
    expect(categories(await crawl(site, { acceptedHosts }))).toEqual(['wrong-domain']);
  });

  it('does not call earlier findings fixed', async () => {
    const earlier = makeFinding({
      crawlId: 'earlier', category: 'duplicate-title', severity: 'medium', url: `${BARE}/a`, evidence: {}, detail: 'A',
    });
    const first = await crawl(web, { previousFindings: [earlier] });
    expect(first.diff).toMatchObject({ newFindings: [{ category: 'wrong-domain' }], resolvedFindings: [] });
    expect(first.findings).toContainEqual(earlier);

    const second = await crawl(web, { previousFindings: first.findings });
    expect(second.diff).toEqual({ newFindings: [], resolvedFindings: [] });
  });
});
