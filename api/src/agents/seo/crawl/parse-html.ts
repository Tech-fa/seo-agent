import * as cheerio from 'cheerio';
import { readBusinessDetails } from '../local-business/page-details';
import { findLeadActions } from '../lead-tracking/lead-actions';
import { readAddresses } from './addresses';
import type { InternalLinkFact, JsonLdBlock, PageFacts } from './types';

function headerValue(headers: Record<string, string>, name: string): string | null {
  const key = Object.keys(headers).find(
    (k) => k.toLowerCase() === name.toLowerCase(),
  );
  return key ? headers[key] ?? null : null;
}

export function normalizeUrl(href: string, base: URL): string | null {
  try {
    const resolved = new URL(href, base);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
      return null;
    }
    resolved.hash = '';
    return resolved.href;
  } catch {
    return null;
  }
}

export function isInternalUrl(url: string, originHost: string): boolean {
  try {
    const u = new URL(url);
    return u.hostname === originHost;
  } catch {
    return false;
  }
}

export function parseHtmlPage(params: {
  url: string;
  finalUrl: string;
  status: number;
  redirectChain: string[];
  headers: Record<string, string>;
  html: string;
  originHost: string;
  fetchedAt: string;
  renderedInChrome: boolean;
}): PageFacts {
  const $ = cheerio.load(params.html);
  const canonical =
    $('link[rel="canonical"]').attr('href')?.trim() ??
    $('link[rel=canonical]').attr('href')?.trim() ??
    null;
  const metaRobots =
    $('meta[name="robots"]').attr('content')?.trim() ??
    $('meta[name=robots]').attr('content')?.trim() ??
    null;
  const title = $('title').first().text().trim() || null;
  const description =
    $('meta[name="description"]').attr('content')?.trim() ??
    $('meta[name=description]').attr('content')?.trim() ??
    null;
  const h1s: string[] = [];
  $('h1').each((_, el) => {
    const t = $(el).text().trim();
    if (t) {
      h1s.push(t);
    }
  });
  const headings: string[] = [];
  $('h1, h2, h3, h4, h5, h6').each((_, el) => {
    const t = $(el).text().trim();
    if (t) {
      headings.push(t);
    }
  });

  const base = new URL(params.finalUrl);
  const internalLinks: InternalLinkFact[] = [];
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href');
    if (!href) {
      return;
    }
    const normalized = normalizeUrl(href, base);
    if (!normalized || !isInternalUrl(normalized, params.originHost)) {
      return;
    }
    internalLinks.push({
      href: normalized,
      anchor: $(el).text().trim(),
    });
  });

  const jsonLd: JsonLdBlock[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).html()?.trim() ?? '';
    if (!raw) {
      return;
    }
    const block: JsonLdBlock = { raw };
    try {
      block.parsed = JSON.parse(raw) as unknown;
    } catch (err) {
      block.parseError = err instanceof Error ? err.message : String(err);
    }
    jsonLd.push(block);
  });

  const business = readBusinessDetails($, params.finalUrl);

  return {
    url: params.url,
    finalUrl: params.finalUrl,
    status: params.status,
    redirectChain: params.redirectChain,
    canonical: canonical ? normalizeUrl(canonical, base) : null,
    metaRobots,
    xRobotsTag: headerValue(params.headers, 'x-robots-tag'),
    title,
    description,
    h1s,
    headings,
    internalLinks,
    jsonLd,
    addresses: readAddresses($, base, jsonLd),
    ...(business ? { business } : {}),
    leadActions: findLeadActions($, base),
    fetchedAt: params.fetchedAt,
    renderedInChrome: params.renderedInChrome,
  };
}