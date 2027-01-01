import { runSeoCrawl } from './crawler';
import type { CrawlDeps, SeoFindingDocument } from './types';
import { isPrivateHost, otherWwwForm, readAcceptedHosts, type HostStatus } from './wrong-domain';

const SITE = 'https://www.acme.example';
const BARE = 'https://acme.example';

interface Reply {
  body?: string;
  status?: number;
  to?: string;
}
type Web = Record<string, string | Reply>;

const page = (head: string, body = ''): string =>
  `<html><head><title>T${Math.random()}</title><meta name="description" content="d">${head}</head><body>${body}</body></html>`;
const canonical = (href: string): string => `<link rel="canonical" href="${href}">`;
const meta = (name: string, content: string): string => `<meta property="${name}" content="${content}">`;
const ld = (node: unknown): string =>
  `<script type="application/ld+json">${JSON.stringify(node)}</script>`;
const sitemap = (...urls: string[]): string =>
  `<urlset>${urls.map((url) => `<url><loc>${url}</loc></url>`).join('')}</urlset>`;

/** The site redirects its other www form correctly, unless `web` says otherwise. */
const HEALTHY: Web = { [`${BARE}/`]: { to: `${SITE}/` }, [`${SITE}/`]: page('') };

interface Options {
  domain?: string;
  acceptedHosts?: unknown;
  missing?: string[];
  unknown?: string[];
  resolveHost?: CrawlDeps['resolveHost'] | null;
  asked?: string[];
}

async function crawl(web: Web, options: Options = {}): Promise<SeoFindingDocument[]> {
  const site: Web = { ...HEALTHY, ...web };
  const resolveHost = async (hostname: string): Promise<HostStatus> => {
    options.asked?.push(hostname);
    if (options.missing?.includes(hostname)) {
      return 'missing';
    }
    return options.unknown?.includes(hostname) ? 'unknown' : 'ok';
  };
  const result = await runSeoCrawl({
    domain: options.domain ?? SITE,
    acceptedHosts: options.acceptedHosts,
    politeness: { requestsPerSecond: 100_000 },
    deps: {
      resolveHost: options.resolveHost === null ? undefined : (options.resolveHost ?? resolveHost),
      fetch: async (url) => {
        const redirectChain = [url];
        let at = url;
        for (;;) {
          if (options.missing?.includes(new URL(at).hostname)) {
            throw new TypeError('fetch failed');
          }
          const entry = site[at] ?? { status: 404 };
          const reply = typeof entry === 'string' ? { body: entry } : entry;
          if (!reply.to) {
            const { body = '', status = 200 } = reply;
            return { url, finalUrl: at, status, headers: {}, body, redirectChain };
          }
          at = new URL(reply.to, at).href;
          redirectChain.push(at);
        }
      },
    },
  });
  return result.findings;
}

const wrong = (findings: SeoFindingDocument[]): SeoFindingDocument[] =>
  findings.filter(({ category }) => category === 'wrong-domain');

describe('each place that can name the wrong domain', () => {
  const OLD = 'https://old.example';

  it.each<[string, Web, boolean]>([
    ['canonical', { [`${SITE}/`]: page(canonical(`${OLD}/`)) }, true],
    ['og:url', { [`${SITE}/`]: page(meta('og:url', `${OLD}/`)) }, false],
    ['twitter:url', { [`${SITE}/`]: page(`<meta name="twitter:url" content="${OLD}/">`) }, false],
    ['JSON-LD url', { [`${SITE}/`]: page(ld({ '@type': 'WebSite', name: 'Acme', url: OLD })) }, false],
    ['JSON-LD @id', { [`${SITE}/`]: page(ld({ '@type': 'WebPage', '@id': `${OLD}/#page` })) }, false],
    ['sitemap', { [`${SITE}/sitemap.xml`]: sitemap(`${SITE}/`, `${OLD}/a`) }, true],
    [
      'robots.txt',
      { [`${SITE}/robots.txt`]: `User-agent: *\nSitemap: ${OLD}/sitemap.xml` },
      true,
    ],
  ])('reports %s', async (place, web, recommendation) => {
    const findings = await crawl(web);
    expect(findings.map(({ category }) => category)).toEqual(['wrong-domain']);
    expect(findings[0]).toMatchObject({
      severity: 'medium',
      url: `${SITE}/`,
      recommendation,
      evidence: {
        host: 'old.example',
        problem: 'another host',
        resolves: 'yes',
        count: 1,
        places: [{ place, count: 1, example: expect.stringContaining(OLD) }],
        next: expect.stringContaining(
          recommendation ? `The owner has to correct: ${place}.` : `You may correct: ${place}.`,
        ),
      },
    });
  });

  it.each([
    ['og:image', meta('og:image', 'https://planned.example/a.png')],
    ['og:image', meta('og:image:secure_url', 'https://planned.example/a.png')],
    ['twitter:image', '<meta name="twitter:image" content="https://planned.example/a.png">'],
    ['JSON-LD image', ld({ '@type': 'Article', image: ['https://planned.example/a.png'] })],
    ['JSON-LD image', ld({ '@type': 'Article', image: { '@type': 'ImageObject', contentUrl: 'https://planned.example/a.png' } })],
    ['JSON-LD logo', ld({ '@type': 'Article', publisher: { '@type': 'Organization', logo: { url: 'https://planned.example/a.png' } } })],
  ])('reports %s on a host that does not exist', async (place, head) => {
    const web = { [`${SITE}/`]: page(head) };
    const [finding, ...rest] = wrong(await crawl(web, { missing: ['planned.example'] }));
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({
      severity: 'high',
      recommendation: false,
      evidence: {
        summary: '1 address uses planned.example, a host that does not exist.',
        resolves: 'no',
        places: [{ place }],
      },
    });
    // On a content network these are normal.
    expect(wrong(await crawl(web))).toEqual([]);
  });

  // On an inner page, where a business may be someone else's.
  const inner = (head: string): Web => ({
    [`${SITE}/`]: page('', '<a href="/in">in</a>'),
    [`${SITE}/in`]: page(head),
  });

  it.each<[string, unknown]>([
    ['WebSite', { '@type': 'WebSite', name: 'A', url: OLD }],
    ['a full type name', { '@type': 'https://schema.org/WebSite', name: 'A', url: OLD }],
    ['ContactPage', { '@type': 'ContactPage', url: OLD }],
    ['BlogPosting', { '@type': 'BlogPosting', url: OLD }],
    ['@graph', { '@graph': [{ '@type': 'WebPage', url: OLD }] }],
    ['isPartOf', { '@type': 'WebPage', isPartOf: { '@type': 'WebSite', name: 'A', url: OLD } }],
    ['mainEntity', { '@type': 'WebPage', mainEntity: { '@type': 'TechArticle', url: OLD } }],
    ['mainEntityOfPage', { '@type': 'BlogPosting', mainEntityOfPage: { '@type': 'WebPage', '@id': OLD } }],
    ['the site before a product', { '@graph': [{ '@type': 'WebPage', url: OLD }, { '@type': 'Product', url: OLD }] }],
    ['the site after a product', { '@graph': [{ '@type': 'Product', url: OLD }, { '@type': 'WebPage', url: OLD }] }],
  ])('knows the page or the site in JSON-LD: %s', async (_, node) => {
    expect(wrong(await crawl(inner(ld(node))))).toHaveLength(1);
  });

  it.each([
    meta('og:image:url', 'https://planned.example/a'),
    meta('OG:Image', 'https://planned.example/a'),
    '<meta name="twitter:image:src" content="https://planned.example/a">',
    ld({ '@type': 'WebPage', image: { '@type': 'ImageObject', url: 'https://planned.example/a' } }),
    ld({ '@type': 'WebPage', logo: { '@type': 'ImageObject', url: 'https://planned.example/a' } }),
    meta('og:image', 'https://planned.example/a').repeat(2) + meta('constructor', 'x'),
  ])('counts one image address in %s', async (head) => {
    const [finding] = wrong(await crawl(inner(head), { missing: ['planned.example'] }));
    expect(finding?.evidence).toMatchObject({ count: 1, places: [{ count: 1 }] });
  });

  it('reads a page on the other www form', async () => {
    const web = inner('');
    web[`${SITE}/in`] = { to: `${BARE}/in` };
    web[`${BARE}/in`] = page(canonical(`${OLD}/`));
    expect(wrong(await crawl(web)).map(({ evidence }) => evidence.host)).toEqual(['old.example']);
  });

  it('reads /sitemap.xml only when robots.txt gives no addresses', async () => {
    const web: Web = {
      [`${SITE}/robots.txt`]: 'Sitemap: /map.xml',
      [`${SITE}/map.xml`]: sitemap(`${SITE}/`, 'mailto:a@b.example'),
      [`${SITE}/sitemap.xml`]: sitemap(`${OLD}/a`),
    };
    expect(await crawl(web)).toEqual([]);
    expect(await crawl({ ...web, [`${SITE}/map.xml`]: sitemap() })).toHaveLength(1);
  });

  it('reads the sitemaps of a sitemap index', async () => {
    const index = `<sitemapindex><sitemap><loc>${SITE}/a.xml</loc></sitemap><sitemap><loc>${OLD}/b.xml</loc></sitemap></sitemapindex>`;
    const [finding] = await crawl({
      [`${SITE}/sitemap.xml`]: index,
      [`${SITE}/a.xml`]: sitemap(`${OLD}/page`),
    });
    expect(finding?.evidence).toMatchObject({
      count: 2,
      places: [{ place: 'sitemap', count: 2, example: `${OLD}/b.xml`, on: `${SITE}/sitemap.xml` }],
    });
  });
});

describe('severity', () => {
  it('is high when the host does not exist, wherever it stands', async () => {
    const web = { [`${SITE}/`]: page(canonical('https://planned.example/')) };
    const [finding] = wrong(await crawl(web, { missing: ['planned.example'] }));
    expect(finding).toMatchObject({ severity: 'high', evidence: { resolves: 'no' } });
    expect(finding?.evidence.summary).toBe(
      '1 address uses planned.example (another host) and not https://www.acme.example. That host does not exist.',
    );
  });

  it('asks for a host without its closing dot', async () => {
    const web = { [`${SITE}/`]: page(canonical('https://planned.example./')) };
    expect(wrong(await crawl(web, { missing: ['planned.example'] }))[0]?.severity).toBe('high');
  });

  it('looks up a limited number of hosts, the own addresses first', async () => {
    const images = (from: number): string =>
      Array.from({ length: 250 }, (_, i) => meta('og:image', `https://i${from + i}.example/`)).join('');
    const asked: string[] = [];
    const web: Web = {
      [`${SITE}/`]: page(images(0), '<a href="/b">b</a>'),
      [`${SITE}/b`]: page(images(1000)),
      [`${SITE}/sitemap.xml`]: sitemap('https://planned.example/'),
    };
    const findings = wrong(await crawl(web, { asked, missing: ['planned.example'] }));
    expect(findings).toMatchObject([{ severity: 'high' }]);
    // The site, its other form and 200 more.
    expect(asked).toHaveLength(202);

    const same = Array.from({ length: 250 }, (_, i) => meta('og:image', `https://planned.example/${i}`));
    const [finding] = wrong(await crawl({ [`${SITE}/`]: page(same.join('')) }, { missing: ['planned.example'] }));
    expect(finding?.evidence.count).toBe(200);
  });

  it('claims nothing when DNS does not answer', async () => {
    const web = { [`${SITE}/`]: page(canonical('https://old.example/')) };
    for (const options of [
      { unknown: ['old.example'] },
      { resolveHost: null },
      { resolveHost: async (): Promise<HostStatus> => 'missing' },
    ]) {
      const [finding, ...rest] = await crawl(web, options);
      expect(rest).toEqual([]);
      expect(finding).toMatchObject({ severity: 'medium', evidence: { resolves: 'not checked' } });
    }
  });
});

describe('the www form and https', () => {
  it.each([
    ['the wrong www form', `${BARE}/a`, 'wrong www form', 'acme.example'],
    ['http', 'http://www.acme.example/a', 'http instead of https', 'www.acme.example'],
    ['http and the wrong www form', 'http://acme.example/a', 'wrong www form', 'acme.example'],
  ])('reports %s, also for an image', async (_, address, problem, host) => {
    for (const head of [canonical(address), meta('og:image', address)]) {
      const [finding, ...rest] = await crawl({ [`${SITE}/`]: page(head), [address]: 'x' });
      expect(rest).toEqual([]);
      expect(finding).toMatchObject({
        category: 'wrong-domain',
        severity: 'medium',
        evidence: { host, problem },
      });
    }
  });

  it('works the other way round for a site without www', async () => {
    const web: Web = {
      [`${SITE}/`]: { to: `${BARE}/` },
      [`${BARE}/`]: page(canonical(`${SITE}/`) + meta('og:url', `${BARE}/`)),
    };
    const [finding, ...rest] = await crawl(web, { domain: 'acme.example' });
    expect(rest).toEqual([]);
    expect(finding?.evidence).toMatchObject({ host: 'www.acme.example', count: 1 });
  });

  it('accepts a site that has no https', async () => {
    const origin = 'http://www.acme.example';
    const web: Web = {
      [`${origin}/`]: page(canonical(`${origin}/`)),
      'http://acme.example/': { to: `${origin}/` },
    };
    expect(await crawl(web, { domain: origin })).toEqual([]);
  });

  it('does not accept a move from https to http', async () => {
    const http = 'http://www.acme.example/';
    const findings = wrong(await crawl({ [`${SITE}/`]: { to: http }, [http]: page(canonical(http)) }));
    expect(findings.map(({ evidence }) => evidence.problem)).toEqual(['http instead of https']);
  });

  it('knows an address without https://', async () => {
    const [finding] = await crawl({ [`${SITE}/`]: page(meta('og:url', 'www.old.example/a')) });
    expect(finding?.evidence.host).toBe('www.old.example');
  });

  it('follows a home page that moves to https', async () => {
    const web: Web = {
      'http://www.acme.example/': { to: `${SITE}/` },
      [`${SITE}/`]: page(canonical(`${SITE}/`)),
    };
    expect(await crawl(web, { domain: 'http://www.acme.example' })).toEqual([]);
  });

  it.each(['', '/', 'https://www.acme.example/', 'HTTPS://WWW.ACME.EXAMPLE/', 'https://www.acme.example./', 'mailto:a@b.example', 'https://['])(
    'finds nothing wrong with %j',
    async (address) => {
      const head = meta('og:url', address) + ld({ '@type': 'WebSite', name: 'Acme', url: address });
      expect(await crawl({ [`${SITE}/`]: page(head) })).toEqual([]);
    },
  );
});

describe('hosts that are normal', () => {
  const home = (...nodes: unknown[]): Web => ({ [`${SITE}/`]: page(nodes.map(ld).join('')) });

  it.each<[string, Web]>([
    ['images on a content network', { [`${SITE}/`]: page(meta('og:image', 'https://cdn.example/a.png')) }],
    ['profiles in sameAs', home({ '@type': 'Organization', url: SITE, sameAs: ['https://facebook.example/acme'] })],
    ['the vocabulary', home({ '@type': 'Product', offers: { '@type': 'Offer', availability: { '@id': 'https://schema.org/InStock' } } })],
    ['an author', home({ '@type': 'Article', author: { '@type': 'Person', url: 'https://author.example/' } })],
    ['a cited page', home({ '@type': 'Article', citation: { '@type': 'WebPage', url: 'https://source.example/' } })],
    ['an event elsewhere', home({ '@type': 'MusicEvent', url: 'https://tickets.example/1' })],
    ['a subdomain of the organization', home({ '@type': 'Organization', url: 'https://shop.acme.example/' })],
    ['a person', home({ '@type': 'Person', url: 'https://person.example/' })],
    ['a node without a type', home({ url: 'https://other.example/' })],
    ['the parent domain of the organization', home({ '@type': 'Organization', url: 'https://example/' })],
    [
      'one business on one page',
      { ...home(), [`${SITE}/`]: page('', '<a href="/partner">p</a>'), [`${SITE}/partner`]: page(ld({ '@type': 'Dentist', url: 'https://partner.example/' })) },
    ],
    [
      'a list of businesses',
      home(...[1, 2, 3, 4, 5, 6].map((n) => ({ '@type': 'Dentist', url: `https://dentist${n}.example/` }))),
    ],
    [
      'the page of someone else behind an own address',
      {
        [`${SITE}/`]: page('', '<a href="/book">Book</a>'),
        [`${SITE}/book`]: { to: 'https://booking.example/acme' },
        'https://booking.example/acme': page(canonical('https://booking.example/acme')),
      },
    ],
    [
      'an error page',
      { [`${SITE}/sitemap.xml`]: sitemap(`${SITE}/gone`), [`${SITE}/gone`]: { status: 404, body: page(meta('og:url', 'https://host.example/404')) } },
    ],
  ])('does not report %s', async (_, web) => {
    expect(wrong(await crawl(web))).toEqual([]);
  });

  it.each<[string, unknown[]]>([
    ['a hotel group', [{ '@type': 'Hotel', url: 'https://hotel1.example/' }, { '@type': 'Hotel', url: 'https://hotel2.example/' }]],
    ['an entity elsewhere', [{ '@type': 'Organization', '@id': 'https://wiki.example/Q1', url: SITE }]],
    ['a podcast', [{ '@type': 'PodcastSeries', url: 'https://podcast.example/1' }]],
    ['a menu', [{ '@type': 'SiteNavigationElement', url: 'https://shop.example/' }]],
  ])('does not report %s of a business that names this site', async (_, nodes) => {
    const web = home({ '@type': 'Organization', name: 'A', url: `${SITE}/` }, ...nodes);
    expect(wrong(await crawl(web))).toEqual([]);
  });

  it('takes the wrong www form for the name of this site too', async () => {
    const web = home(
      { '@type': 'Organization', name: 'A', url: `${BARE}/` },
      { '@type': 'Hotel', url: 'https://hotel.example/' },
    );
    expect(wrong(await crawl(web)).map(({ evidence }) => evidence.host)).toEqual(['acme.example']);
  });

  it('does not count images on a host that also has the sitemap', async () => {
    const web: Web = {
      [`${SITE}/robots.txt`]: 'Sitemap: https://cdn.example/sitemap.xml',
      [`${SITE}/`]: page(meta('og:image', 'https://cdn.example/a.png')),
    };
    const [finding] = wrong(await crawl(web));
    expect(finding?.evidence).toMatchObject({ count: 1, places: [{ place: 'robots.txt' }] });
  });

  it('does not take a subdomain for the site in a canonical', async () => {
    const [finding] = wrong(
      await crawl({ [`${SITE}/`]: page(canonical('https://staging.www.acme.example/')) }),
    );
    expect(finding?.evidence.host).toBe('staging.www.acme.example');
  });

  it('knows an organization on a home page that leads to a language', async () => {
    const web: Web = {
      [`${SITE}/`]: { to: '/en/' },
      [`${SITE}/en/`]: page(ld({ '@type': 'Organization', name: 'A', url: 'https://old.example/' })),
    };
    expect(wrong(await crawl(web))).toHaveLength(1);
  });

  it('takes an organization on the home page, or on two pages, for the own one', async () => {
    const organization = ld({ '@graph': [{ '@type': ['Organization', 'Dentist'], url: 'https://old.example/' }] });
    const two: Web = {
      [`${SITE}/sitemap.xml`]: sitemap(`${SITE}/a`, `${SITE}/b`),
      [`${SITE}/a`]: page(organization),
      [`${SITE}/b`]: page(organization),
    };
    expect(wrong(await crawl({ [`${SITE}/`]: page(organization) }))).toHaveLength(1);
    expect(wrong(await crawl(two))[0]?.evidence).toMatchObject({ count: 2 });
  });
});

describe('hosts the owner accepts', () => {
  const web: Web = {
    [`${SITE}/`]: page(canonical('https://main.example/') + meta('og:image', 'https://cdn.example/a.png')),
  };

  it.each([['main.example'], ['https://main.example/shop'], [' MAIN.example ']])(
    'does not report %j, not even when it does not exist',
    async (host) => {
      expect(await crawl(web, { acceptedHosts: [host] })).toEqual([]);
      expect(
        wrong(await crawl(web, { acceptedHosts: [host, 'cdn.example'], missing: ['main.example', 'cdn.example'] })),
      ).toEqual([]);
    },
  );

  it.each([undefined, null, 'main.example', [], ['', 'ample', 'www.main.example', 5]])(
    'still reports it with %j',
    async (acceptedHosts) => {
      expect(await crawl(web, { acceptedHosts })).toHaveLength(1);
    },
  );

  it('reads each way to write a host', () => {
    expect([...readAcceptedHosts(['A.example', 'http://b.example:8080/x', 'c.example.', ' ', '::'])]).toEqual([
      'a.example',
      'b.example:8080',
      'c.example',
    ]);
  });

  it('accepts the host of an organization', async () => {
    const head = ld({ '@type': 'Organization', name: 'A', url: 'https://main.example/' });
    const home = { [`${SITE}/`]: page(head) };
    expect(wrong(await crawl(home))).toHaveLength(1);
    expect(wrong(await crawl(home, { acceptedHosts: ['main.example'] }))).toEqual([]);
  });

  it('allows a www form that does not redirect', async () => {
    expect(await crawl({ [`${BARE}/`]: page('') }, { acceptedHosts: ['acme.example'] })).toEqual([]);
  });
});

describe('hosts only the developer can reach', () => {
  it.each([
    ['og:image', meta('og:image', 'http://localhost:3000/og.png'), 'localhost:3000'],
    ['twitter:image', '<meta name="twitter:image" content="http://127.0.0.1:3000/a">', '127.0.0.1:3000'],
    ['canonical', canonical('https://acme.test/'), 'acme.test'],
    ['og:url', meta('og:url', 'http://[::1]/'), '[::1]'],
  ])('reports %s', async (place, head, host) => {
    const asked: string[] = [];
    const [finding, ...rest] = await crawl({ [`${SITE}/`]: page(head) }, { asked });
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({
      severity: 'high',
      evidence: { host, problem: 'not public', places: [{ place }] },
    });
    expect(finding?.evidence.summary).toContain('only the developer');
    expect(finding?.evidence.next).not.toContain('acceptedHosts');
    expect(asked).toEqual(['www.acme.example', 'acme.example']);
  });

  it.each([
    ['localhost', true], ['a.localhost', true], ['nas.local', true], ['10.1.2.3', true], ['172.16.0.1', true],
    ['192.168.1.1', true], ['169.254.1.1', true], ['0.0.0.0', true], ['[fd00::1]', true], ['[fe80::1]', true],
    ['mylocalhost', false], ['test.example', false], ['172.32.0.1', false], ['8.8.8.8', false], ['[2001:db8::1]', false],
  ])('%s: %s', (host, isPrivate) => {
    expect(isPrivateHost(host)).toBe(isPrivate);
  });

  it('allows them on a site that is one itself', async () => {
    const origin = 'http://localhost:3000';
    const web = { [`${origin}/`]: page(meta('og:image', 'http://127.0.0.1:9000/a.png')) };
    expect(await crawl(web, { domain: origin })).toEqual([]);
  });
});

describe('what the owner is told to do', () => {
  it('fits the problem, and the own host cannot be accepted', async () => {
    const insecure = { [`${SITE}/`]: page(canonical('http://www.acme.example/')) };
    const [finding] = wrong(await crawl(insecure, { acceptedHosts: ['www.acme.example'] }));
    expect(finding?.evidence.next).toBe('The owner has to correct: canonical.');
    const [form] = wrong(await crawl({ [`${SITE}/`]: page(canonical(`${BARE}/`)) }));
    expect(form?.evidence.next).toMatch(/correct the domain in the profile\.$/);
  });
});

describe('one finding per host', () => {
  const pages = ['/', '/a', '/b'];
  const web: Web = {
    [`${SITE}/robots.txt`]: 'Sitemap: /map.xml\nSitemap: https://old.example/sitemap.xml',
    [`${SITE}/map.xml`]: sitemap(...pages.map((path) => SITE + path), 'https://old.example/c'),
    ...Object.fromEntries(
      pages.map((path) => [
        SITE + path,
        page(
          canonical(`https://old.example${path}`) +
            meta('og:url', `https://old.example${path}`) +
            meta('og:image', 'https://old.example/logo.png') +
            meta('twitter:url', `${BARE}${path}`),
        ),
      ]),
    ),
  };

  it('counts every address and shows an example per place', async () => {
    const findings = await crawl(web);
    expect(findings.map(({ evidence }) => evidence.host)).toEqual(['acme.example', 'old.example']);
    expect(findings[1]).toMatchObject({
      recommendation: true,
      evidence: {
        summary: '8 addresses use old.example (another host) and not https://www.acme.example.',
        count: 8,
        places: [
          { place: 'canonical', count: 3, example: 'https://old.example/', on: `${SITE}/` },
          { place: 'og:url', count: 3 },
          { place: 'robots.txt', count: 1, on: `${SITE}/robots.txt` },
          { place: 'sitemap', count: 1, on: `${SITE}/map.xml` },
        ],
        next: 'The owner has to correct: canonical, robots.txt, sitemap. You may correct: og:url. If the host is right, the owner can add it to acceptedHosts in the settings.',
      },
    });
  });

  it('keeps its identity and stays short when the addresses change', async () => {
    const long = `https://old.example/${'x'.repeat(500)}`;
    const everywhere = page(
      canonical(long) +
        ['og:url', 'og:image', 'twitter:url', 'twitter:image'].map((name) => meta(name, long)).join('') +
        ld({ '@type': 'WebSite', name: 'Acme', '@id': long, url: long, image: long, logo: long }),
    );
    const [finding] = wrong(
      await crawl({ [`${SITE}/`]: everywhere }, { missing: ['old.example'] }),
    );
    expect(finding?.fingerprint).toBe((await crawl(web))[1]?.fingerprint);
    expect((finding?.evidence.places as unknown[]).length).toBe(9);
    expect(JSON.stringify(finding).length).toBeLessThan(2600);
  });

  it('asks DNS once per host', async () => {
    const asked: string[] = [];
    await crawl(web, { asked });
    expect(asked.filter((host) => host === 'old.example')).toHaveLength(1);
  });

  it('counts a page once that two addresses lead to', async () => {
    const web: Web = {
      [`${SITE}/sitemap.xml`]: sitemap(`${SITE}/`, `${SITE}/index`),
      [`${SITE}/index`]: { to: '/' },
      [`${SITE}/`]: page(canonical('https://old.example/')),
    };
    expect(wrong(await crawl(web)).map(({ evidence }) => evidence.count)).toEqual([1]);
  });
});

describe('a very large sitemap', () => {
  it('does not stop the crawl', async () => {
    const files = [1, 2, 3, 4].map((n) => `${SITE}/${n}.xml`);
    const web: Web = {
      [`${SITE}/sitemap.xml`]: `<sitemapindex>${files.map((file) => `<loc>${file}</loc>`).join('')}</sitemapindex>`,
    };
    files.forEach((file) => {
      web[file] = '<loc>https://old.example/</loc>'.repeat(50_000);
    });
    expect((await crawl(web))[0]?.evidence.count).toBe(200_000);
  }, 60_000);
});

describe('a sitemap on a host that does not exist', () => {
  it('does not stop the crawl, which then uses the own sitemap', async () => {
    const web: Web = {
      [`${SITE}/robots.txt`]: 'Sitemap: https://planned.example/sitemap.xml\nSitemap: https://[',
      [`${SITE}/sitemap.xml`]: sitemap(`${SITE}/a`),
      [`${SITE}/a`]: page(canonical('https://planned.example/a')),
    };
    const [finding, ...rest] = await crawl(web, { missing: ['planned.example'] });
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({ severity: 'high', evidence: { count: 2 } });
  });
});

describe('the other www form', () => {
  it.each<[string, Web, string, string]>([
    ['answers itself', { [`${BARE}/`]: page('') }, 'medium', 'it answers itself with status 200'],
    ['gives an error', { [`${BARE}/`]: { status: 500 } }, 'medium', 'it answers itself with status 500'],
    ['leads elsewhere', { [`${BARE}/`]: { to: 'https://old.example/' } }, 'medium', 'it leads to https://old.example/'],
    [
      'takes two steps',
      { [`${BARE}/`]: { to: 'http://www.acme.example/' }, 'http://www.acme.example/': { to: `${SITE}/` } },
      'low',
      'it takes 2 steps',
    ],
  ])('%s', async (_, web, severity, problem) => {
    const findings = await crawl(web);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      category: 'www-redirect',
      severity,
      recommendation: true,
      url: `${SITE}/`,
      evidence: { summary: `${BARE}/ should redirect to ${SITE}/ in one step, but ${problem}.` },
    });
  });

  it('may lead on inside the site', async () => {
    expect(await crawl({ [`${SITE}/`]: { to: '/en/' }, [`${SITE}/en/`]: page('') })).toEqual([]);
  });

  it.each<[string, Web, string]>([
    ['is closed to crawlers', { [`${BARE}/robots.txt`]: 'User-agent: *\nDisallow: /' }, BARE],
    ['fails', { [`${SITE}/`]: { status: 503 } }, BARE],
    ['moved', { [`${SITE}/`]: { to: 'https://new.example/' }, 'https://new.example/': page('') }, SITE],
  ])('is not judged when the home page %s', async (_, web, domain) => {
    const findings = await crawl(web, { domain });
    expect(findings.filter(({ category }) => category === 'www-redirect')).toEqual([]);
  });

  it('may lead to https on a site that has no https yet', async () => {
    const web: Web = {
      'http://acme.example/': page(''),
      'http://www.acme.example/': { to: `${BARE}/` },
      [`${BARE}/`]: page(''),
    };
    expect(await crawl(web, { domain: 'http://acme.example' })).toEqual([]);
  });

  it('is not expected below a main domain', async () => {
    const web: Web = { 'https://shop.acme.example/': page('') };
    expect(await crawl(web, { domain: 'shop.acme.example' })).toEqual([]);
    expect(await crawl({ ...web, 'https://www.shop.acme.example/': page('') }, { domain: 'shop.acme.example' })).toHaveLength(1);
  });

  it('is reported when it does not exist or answer, for a main domain only', async () => {
    const [missing] = await crawl({}, { missing: ['acme.example'] });
    expect(missing).toMatchObject({ category: 'www-redirect', severity: 'low' });
    expect(missing?.evidence.summary).toContain('that host does not exist');

    const down = async (hostname: string): Promise<HostStatus> => (hostname === 'x' ? 'missing' : 'ok');
    const [silent] = await crawl({}, { missing: ['acme.example'], resolveHost: down });
    expect(silent).toMatchObject({ severity: 'medium' });
    expect(silent?.evidence.summary).toContain('it, or the address it leads to, does not answer');

    for (const host of ['shop.acme.example', 'a.b.co.uk']) {
      const web: Web = { [`https://${host}/`]: page('') };
      expect(await crawl(web, { domain: host, missing: [`www.${host}`] })).toEqual([]);
      expect(await crawl(web, { domain: host, missing: [`www.${host}`], resolveHost: down })).toEqual([]);
    }
    const web: Web = { 'https://acme.co.uk/': page('') };
    expect(await crawl(web, { domain: 'acme.co.uk', missing: ['www.acme.co.uk'] })).toHaveLength(1);
    const main: Web = { [`${BARE}/`]: page('') };
    expect(await crawl(main, { domain: BARE, missing: ['www.acme.example'] })).toHaveLength(1);
    const deep: Web = { 'https://www.shop.acme.example/': page('') };
    expect(
      await crawl(deep, { domain: 'www.shop.acme.example', missing: ['shop.acme.example'] }),
    ).toHaveLength(1);
  });

  it.each([
    ['acme.example', 'www.acme.example'],
    ['www.acme.example:8080', 'acme.example:8080'],
    ['127.0.0.1:3000', null],
    ['[::1]:3000', null],
    ['localhost', null],
  ])('of %s is %s', (host, other) => {
    expect(otherWwwForm(host)).toBe(other);
  });
});

describe('a profile with an old domain', () => {
  it('is reported, and the other form then counts as the site', async () => {
    const web: Web = { [`${SITE}/`]: page(canonical(`${SITE}/`)) };
    const [finding, ...rest] = await crawl(web, { domain: BARE });
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({
      category: 'wrong-domain',
      recommendation: true,
      evidence: {
        summary: 'The profile says the site is at acme.example, but its home page redirects to www.acme.example.',
      },
    });
    expect(await crawl(web, { domain: BARE, acceptedHosts: ['www.acme.example'] })).toEqual([]);
  });

  it('is not judged by a home page that fails', async () => {
    const web: Web = {
      [`${SITE}/`]: { status: 503 },
      [`${BARE}/sitemap.xml`]: sitemap(`${BARE}/a`),
      [`${BARE}/a`]: page(canonical(`${BARE}/a`)),
    };
    expect(wrong(await crawl(web, { domain: BARE }))).toEqual([]);
  });

  it('does not make another domain the right one', async () => {
    const findings = await crawl({
      [`${SITE}/`]: { to: 'https://parked.example/' },
      'https://parked.example/': page(canonical('https://parked.example/')),
      [`${SITE}/sitemap.xml`]: sitemap(`${SITE}/a`),
      [`${SITE}/a`]: page(canonical(`${SITE}/a`)),
    });
    expect(wrong(findings).map(({ evidence }) => evidence.host)).toEqual(['parked.example']);
  });
});
