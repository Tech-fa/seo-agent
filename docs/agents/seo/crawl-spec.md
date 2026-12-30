# SEO technical crawl (FR-SEO-TECH-01–05)

Pack implementation lives under `api/src/agents/seo/crawl/`.

## Behaviour

- Starts at the instance profile `domain` (normalized to `https://` when scheme omitted).
- Fetches `robots.txt` and honours `Disallow` / `Allow` for `AgentPlatform-SEO-Crawler/1.0`.
- Reads `Sitemap` directives from `robots.txt`, else tries `/sitemap.xml`; supports sitemap indexes.
- Discovers URLs from sitemaps and by following internal links on the same host, up to **5,000** URLs.
- Politeness: **4** concurrent fetches, **5** requests per second, custom user agent.
- When initial HTML has no `<title>`, optionally re-fetches through the platform browser (`PackToolContext.services.browser`).
- Per URL stores: status, redirect chain, canonical, meta robots, `X-Robots-Tag`, title, meta description, H1, headings, internal links (with anchor text), JSON-LD blocks.
- Raises findings for duplicate/missing descriptions (200 pages), broken internal links, redirect chains over one hop, canonicals targeting non-200 URLs, and invalid JSON-LD (parse errors or missing required fields for common types in `schema-rules.ts`).
- Guard-forbidden fix areas (`canonical`, `redirect`, `noindex`, `robots`, `status-code`) are stored as **recommendations** (`recommendation: true`).
- Each crawl is diffed with the previous crawl: fixed (resolved) and new findings by stable `fingerprint`.
- `robots.txt` is read as Google documents it: groups for the same crawler count together, `*` and `$` work in rules, the longest rule wins and allow wins a tie.
- Links and canonicals to pages that `robots.txt` keeps the crawl out of are not reported as broken, because nothing is known about them.
- Checks which AI crawlers may read the site: see `ai-visibility-spec.md`.
- Collections: `seo_crawls`, `seo_pages`, `seo_findings`.
- Tools: `seo.crawl_run`, `seo.crawl_diff`, `seo.findings_list` (read-only, shareable).

## Verification

- Integration: `api/test/crawl.int-spec.ts` (fixture HTTP site under `api/test/fixtures/crawl/`).
- Unit: `api/src/agents/seo/crawl/findings.spec.ts`.