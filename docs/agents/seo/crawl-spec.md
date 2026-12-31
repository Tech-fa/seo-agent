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
- Each crawl is diffed with the previous crawl: fixed (resolved) and new findings by stable `fingerprint`. Only the categories a crawl raises (`CRAWL_FINDING_CATEGORIES`) are compared. Findings of other checks, such as Core Web Vitals, mobile layout and index decisions, stay as they are, and `seo.crawl_diff` does not list them. An index decision settles the `index-exclude` finding of its URL itself.
- Collections: `seo_crawls`, `seo_pages`, `seo_findings`.
- Tools: `seo.crawl_run`, `seo.crawl_diff`, `seo.findings_list` (read-only, shareable).

## Verification

- Integration: `api/test/crawl.int-spec.ts` (fixture HTTP site under `api/test/fixtures/crawl/`).
- Unit: `api/src/agents/seo/crawl/findings.spec.ts`.