export function parseSitemapLocs(xml: string): { urls: string[]; sitemaps: string[] } {
  const urls: string[] = [];
  const sitemaps: string[] = [];
  const locRe = /<loc>\s*([^<]+?)\s*<\/loc>/gi;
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
  const seenSitemaps = new Set<string>();
  const out = new Set<string>();
  const queue = [...seeds];

  while (queue.length > 0) {
    const sitemapUrl = queue.shift();
    if (!sitemapUrl || seenSitemaps.has(sitemapUrl)) {
      continue;
    }
    seenSitemaps.add(sitemapUrl);
    const xml = await fetchText(sitemapUrl);
    const { urls, sitemaps } = parseSitemapLocs(xml);
    for (const u of urls) {
      out.add(u);
    }
    for (const sm of sitemaps) {
      if (!seenSitemaps.has(sm)) {
        queue.push(sm);
      }
    }
  }
  return [...out];
}