import { collectSitemapUrls, parseSitemapLocs } from './sitemap';

it('reads each way to write an address', () => {
  const xml = '<loc> https://a.example/x </loc><loc><![CDATA[ https://a.example/y ]]></loc><loc>https://a.example/[z]</loc>';
  expect(parseSitemapLocs(xml).urls).toEqual(['https://a.example/x', 'https://a.example/y', 'https://a.example/[z]']);
});

describe('collectSitemapUrls', () => {
  it('returns each page once, and no sitemaps', async () => {
    const files: Record<string, string> = {
      'https://a.example/index.xml':
        '<sitemapindex><sitemap><loc>https://a.example/1.xml</loc></sitemap></sitemapindex>',
      'https://a.example/1.xml':
        '<urlset><url><loc>https://a.example/p</loc></url><url><loc>https://a.example/p</loc></url></urlset>',
    };
    const urls = await collectSitemapUrls(async (url) => files[url] ?? '', ['https://a.example/index.xml']);
    expect(urls).toEqual(['https://a.example/p']);
  });
});
