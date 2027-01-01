import type { SitemapEntry } from './wrong-domain';

export function parseSitemapLocs(xml: string): { urls: string[]; sitemaps: string[] } {
  const urls: string[] = [];
  const sitemaps: string[] = [];
  const locRe = /<loc>\s*(?:<!\[CDATA\[\s*)?([^<]+?)\s*(?:\]\]>\s*)?<\/loc>/gi;
  const isIndex = /<sitemapindex/i.test(xml);
  let m: RegExpExecArray | null;
  while ((m = locRe.exec(xml)) !== null) {
    const loc = m[1]?.trim();
    if (!loc) {
      continue;
    }
    if (isIndex) {
      sitemaps.push(loc);
    } else {
      urls.push(loc);
    }
  }
  return { urls, sitemaps };
}

export async function collectSitemapUrls(
  fetchText: (url: string) => Promise<string>,
  seeds: string[],
): Promise<string[]> {
  const entries = await collectSitemapEntries(fetchText, seeds);
  return [...new Set(entries.filter((entry) => entry.isPage).map(({ url }) => url))];
}

/** Every address in the sitemaps, other sitemaps included, and the sitemap that names it. */
export async function collectSitemapEntries(
  fetchText: (url: string) => Promise<string>,
  seeds: string[],
): Promise<(SitemapEntry & { isPage: boolean })[]> {
  const seenSitemaps = new Set<string>();
  const out: (SitemapEntry & { isPage: boolean })[] = [];
  const queue = [...seeds];

  while (queue.length > 0) {
    const sitemapUrl = queue.shift();
    if (!sitemapUrl || seenSitemaps.has(sitemapUrl)) {
      continue;
    }
    seenSitemaps.add(sitemapUrl);
    const xml = await fetchText(sitemapUrl);
    const { urls, sitemaps } = parseSitemapLocs(xml);
    for (const url of urls) {
      out.push({ url, sitemap: sitemapUrl, isPage: true });
    }
    for (const sm of sitemaps) {
      out.push({ url: sm, sitemap: sitemapUrl, isPage: false });
      if (!seenSitemaps.has(sm)) {
        queue.push(sm);
      }
    }
  }
  return out;
}