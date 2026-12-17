import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { SEO_CRAWL_USER_AGENT } from '../../../src/agents/seo/crawl/types';

export interface CrawlFixturePage {
  path: string;
  title?: string;
  description?: string;
  canonical?: string;
  jsonLd?: string;
  links?: { href: string; text?: string }[];
  status?: number;
  redirectTo?: string;
  bodyExtra?: string;
  spaShell?: boolean;
}

export interface CrawlFixtureConfig {
  pages: CrawlFixturePage[];
  disallowPaths?: string[];
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeAttr(s: string): string {
  return escapeHtml(s).replace(/"/g, '&quot;');
}

function pageHtml(origin: string, page: CrawlFixturePage): string {
  if (page.spaShell) {
    return `<!DOCTYPE html><html><head></head><body><div id="app"></div></body></html>`;
  }
  const desc =
    page.description !== undefined
      ? `<meta name="description" content="${escapeAttr(page.description)}">`
      : '';
  const canonical = page.canonical
    ? `<link rel="canonical" href="${escapeAttr(page.canonical)}">`
    : '';
  const jsonLd = page.jsonLd
    ? `<script type="application/ld+json">${page.jsonLd}</script>`
    : '';
  const links = (page.links ?? [])
    .map(
      (l) =>
        `<a href="${escapeAttr(l.href)}">${escapeHtml(l.text ?? l.href)}</a>`,
    )
    .join('\n');
  void origin;
  const title = page.title ?? 'Untitled';
  return `<!DOCTYPE html><html><head><title>${escapeHtml(title)}</title>${desc}${canonical}${jsonLd}</head><body><h1>${escapeHtml(title)}</h1>${page.bodyExtra ?? ''}${links}</body></html>`;
}

export function buildDefaultCrawlFixturePages(): CrawlFixturePage[] {
  const healthy: CrawlFixturePage[] = [];
  for (let i = 1; i <= 20; i += 1) {
    const n = String(i).padStart(2, '0');
    healthy.push({
      path: `/page-${n}/`,
      title: `Healthy page ${n}`,
      description: `Description for page ${n}`,
    });
  }

  return [
    {
      path: '/',
      title: 'Crawl fixture home',
      description: 'Home description',
    },
    { path: '/dup-a/', title: 'Duplicate title sample', description: 'Dup A' },
    { path: '/dup-b/', title: 'Duplicate title sample', description: 'Dup B' },
    { path: '/no-desc/', title: 'Missing description page' },
    {
      path: '/link-broken-1/',
      title: 'Broken link host 1',
      description: 'Has one broken link',
      links: [{ href: '/missing-a/', text: 'broken target a' }],
    },
    {
      path: '/link-broken-2/',
      title: 'Broken link host 2',
      description: 'Has another broken link',
      links: [{ href: '/missing-b/', text: 'broken target b' }],
    },
    {
      path: '/redirect-hop/',
      title: 'Redirect chain entry',
      description: 'Three hop redirect',
      redirectTo: '/hop-1/',
    },
    { path: '/hop-1/', redirectTo: '/hop-2/' },
    { path: '/hop-2/', redirectTo: '/hop-3/' },
    {
      path: '/hop-3/',
      title: 'Redirect final',
      description: 'Final hop landing',
    },
    {
      path: '/bad-canonical/',
      title: 'Bad canonical',
      description: 'Points to missing canonical target',
      canonical: '/missing-canonical/',
    },
    {
      path: '/bad-json-1/',
      title: 'Invalid JSON-LD parse',
      description: 'Broken JSON',
      jsonLd: '{ not json',
    },
    {
      path: '/bad-json-2/',
      title: 'Invalid JSON-LD schema',
      description: 'Missing Product fields',
      jsonLd: JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'Product',
      }),
    },
    {
      path: '/private/secret/',
      title: 'Private disallowed',
      description: 'Should never be crawled',
    },
    ...healthy,
  ];
}

export function createCrawlFixtureConfig(): CrawlFixtureConfig {
  return {
    pages: buildDefaultCrawlFixturePages(),
    disallowPaths: ['/private'],
  };
}

function sitemapXml(origin: string, paths: string[]): string {
  const locs = paths
    .map((p) => `  <url><loc>${origin}${p}</loc></url>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${locs}\n</urlset>`;
}

function sitemapIndexXml(origin: string, sitemaps: string[]): string {
  const locs = sitemaps
    .map((p) => `  <sitemap><loc>${origin}${p}</loc></sitemap>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${locs}\n</sitemapindex>`;
}

export function sitemapEligiblePaths(config: CrawlFixtureConfig): string[] {
  return config.pages
    .map((p) => p.path)
    .filter((p) => !p.startsWith('/private'))
    .filter((p) => !p.startsWith('/hop-'))
    .filter((p) => !p.startsWith('/missing'));
}

export async function startCrawlFixtureServer(
  config: CrawlFixtureConfig,
): Promise<{
  origin: string;
  fetchedPaths: string[];
  close: () => Promise<void>;
}> {
  const byPath = new Map(config.pages.map((p) => [p.path, p]));
  const fetchedPaths: string[] = [];

  const server = http.createServer((req, res) => {
    const ua = req.headers['user-agent'] ?? '';
    if (!String(ua).includes(SEO_CRAWL_USER_AGENT)) {
      res.statusCode = 403;
      res.end('forbidden ua');
      return;
    }

    let path = req.url?.split('?')[0] ?? '/';
    if (
      path !== '/robots.txt' &&
      !path.includes('.xml') &&
      !path.endsWith('/')
    ) {
      path = `${path}/`;
    }

    const origin = `http://${req.headers.host}`;

    const finishHtml = (page: CrawlFixturePage): void => {
      fetchedPaths.push(path);
      if (page.redirectTo) {
        res.statusCode = 302;
        res.setHeader('location', page.redirectTo);
        res.end();
        return;
      }
      res.statusCode = page.status ?? 200;
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.end(pageHtml(origin, page));
    };

    if (path === '/robots.txt') {
      const disallow = (config.disallowPaths ?? [])
        .map((d) => `Disallow: ${d}`)
        .join('\n');
      res.setHeader('content-type', 'text/plain');
      res.end(`User-agent: *\n${disallow}\nSitemap: ${origin}/sitemap.xml`);
      return;
    }

    if (path === '/sitemap.xml') {
      res.setHeader('content-type', 'application/xml');
      res.end(sitemapIndexXml(origin, ['/sitemap-a.xml', '/sitemap-b.xml']));
      return;
    }

    if (path === '/sitemap-a.xml' || path === '/sitemap-b.xml') {
      const eligible = sitemapEligiblePaths(config);
      const half = Math.ceil(eligible.length / 2);
      const slice =
        path === '/sitemap-a.xml'
          ? eligible.slice(0, half)
          : eligible.slice(half);
      res.setHeader('content-type', 'application/xml');
      res.end(sitemapXml(origin, slice));
      return;
    }

    const page = byPath.get(path);
    if (page) {
      finishHtml(page);
      return;
    }

    if (path.startsWith('/missing')) {
      res.statusCode = 404;
      res.end('not found');
      return;
    }

    res.statusCode = 404;
    res.end('not found');
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as AddressInfo;
  const origin = `http://127.0.0.1:${addr.port}`;

  return {
    origin,
    fetchedPaths,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

export function createFixtureFetch(origin: string) {
  return async (url: string) => {
    let currentUrl = url;
    const redirectChain: string[] = [url];
    let current = await fetch(url, {
      headers: { 'User-Agent': SEO_CRAWL_USER_AGENT },
      redirect: 'manual',
    });
    const headers: Record<string, string> = {};
    let hops = 0;
    while (current.status >= 300 && current.status < 400 && hops < 10) {
      current.headers.forEach((v, k) => {
        headers[k] = v;
      });
      const loc = current.headers.get('location');
      if (!loc) {
        break;
      }
      currentUrl = new URL(loc, currentUrl).href;
      redirectChain.push(currentUrl);
      hops += 1;
      current = await fetch(currentUrl, {
        headers: { 'User-Agent': SEO_CRAWL_USER_AGENT },
        redirect: 'manual',
      });
    }
    current.headers.forEach((v, k) => {
      headers[k] = v;
    });
    const body = await current.text();
    return {
      url,
      finalUrl: currentUrl,
      status: current.status,
      headers,
      body,
      redirectChain,
    };
  };
}