# SEO technical crawl (FR-SEO-TECH-01–05, 08)

Pack implementation lives under `api/src/agents/seo/crawl/`.

## Behaviour

- Starts at the instance profile `domain` (normalized to `https://` when scheme omitted).
- The home page decides which host is crawled. When it redirects to the same domain with or without `www`, the crawl uses the host it ends on, with the `robots.txt` and sitemap of that host. Links and sitemap addresses that still name the form in the profile are read on that host.
- When the home page redirects to another domain (a subdomain too), the crawl stops: one high `wrong-domain` finding, no pages, AI crawler access Unknown. Findings that were open stay open, because nothing was checked. `acceptedHosts` does not change this.
- Fetches `robots.txt` and honours `Disallow` / `Allow` for `AgentPlatform-SEO-Crawler/1.0`.
- Reads `Sitemap` directives from `robots.txt`, and tries `/sitemap.xml` when there are none or they give no address; supports sitemap indexes.
- Discovers URLs from sitemaps and by following internal links on the same host, up to **5,000** URLs.
- Politeness: **4** concurrent fetches, **5** requests per second, custom user agent.
- When initial HTML has no `<title>`, optionally re-fetches through the platform browser (`PackToolContext.services.browser`).
- Per URL stores: status, redirect chain, canonical, meta robots, `X-Robots-Tag`, title, meta description, H1, headings, internal links (with anchor text), JSON-LD blocks, lead actions (`tel:` and `mailto:` links, forms; see `lead-tracking-spec.md`), and the contact details the page shows.
- Raises findings for duplicate/missing descriptions (200 pages), broken internal links, redirect chains over one hop, canonicals targeting non-200 URLs on the same host, and invalid JSON-LD (parse errors or missing required fields for common types in `schema-rules.ts`, for every value of `@type`).
- Checks the site's own local business: recommended details, differences between pages, Google Business Profile link and reviews of itself. See `docs/agents/seo/local-business-spec.md`.
- Guard-forbidden fix areas (`canonical`, `redirect`, `noindex`, `robots`, `status-code`) are stored as **recommendations** (`recommendation: true`).
- Each crawl is diffed with the previous crawl: fixed (resolved) and new findings by stable `fingerprint`. Only the categories a crawl raises (`CRAWL_FINDING_CATEGORIES`) are compared. Findings of other checks, such as Core Web Vitals, mobile layout and index decisions, stay as they are, and `seo.crawl_diff` does not list them. An index decision settles the `index-exclude` finding of its URL itself.
- `robots.txt` is read as Google documents it: groups for the same crawler count together, `*` and `$` work in rules, the longest rule wins and allow wins a tie.
- Links and canonicals to pages that `robots.txt` keeps the crawl out of are not reported as broken, because nothing is known about them.
- Checks which AI crawlers may read the site: see `ai-visibility-spec.md`.
- Collections: `seo_crawls`, `seo_pages`, `seo_findings`.
- Tools: `seo.crawl_run`, `seo.crawl_diff`, `seo.findings_list` (read-only, shareable).

## Addresses on the wrong domain (FR-SEO-TECH-08)

The crawl compares every address the site gives for itself with the domain in the profile, including `www` and `https`. If the home page only moves to the other `www` form or from `http` to `https`, that is taken as the site's address, and a different host in the profile is a finding too.

| Read from | Reported when it is on another host |
|---|---|
| canonical, `og:url`, `twitter:url`, sitemap, `Sitemap` lines in `robots.txt` | always |
| JSON-LD `url` and `@id` of the page or site (`WebSite`, `WebPage`, `Article`…) | always |
| JSON-LD `url` and `@id` of an organization | when it is on the home page or on two pages, no organization names this site, and at most five such hosts exist |
| `og:image`, `twitter:image`, JSON-LD `image` and `logo`, and every other JSON-LD `url` and `@id` | only when the host does not exist |

- The wrong `www` form, `http` on an `https` site, and a host only the developer can reach (`localhost`, `.local`, `.test`, a private IP address; always `high`) are reported in all these places. `sameAs` and the `schema.org` vocabulary are never read.
- One `wrong-domain` finding per wrong host, with a count and per place a count and one example. For another host that exists, only the addresses that should be the site's own are counted. It is `high` when DNS says the host does not exist, else `medium`. A DNS failure is never read as "does not exist".
- It is a recommendation when a canonical, the sitemap or `robots.txt` is among the places; `evidence.next` says what the owner has to correct and what the agent may correct.
- `www-redirect`: the other `www` form has to redirect to the chosen one in a single step. Always a recommendation. It is not checked when the home page could not be read.
- `seo.crawl_run` answers with one line per problem in `domainProblems`, which the crawl task reports to the owner.
- The owner accepts a host with the setting `acceptedHosts`. The next crawl then marks its finding as fixed. The site's own host cannot be accepted, and `*` is not supported.
- Limits: pages on another host are not crawled; at most 200 addresses per page and 200 hosts per crawl are looked up; an organization's old domain on a single inner page is not reported; a host that exists but shows an error or a parking page counts as existing.

## Verification

- Integration: `api/test/crawl.int-spec.ts` (fixture HTTP site under `api/test/fixtures/crawl/`) and `api/test/crawl-tools.int-spec.ts`.
- Unit: `findings.spec.ts`, `crawl-host.spec.ts` (redirect of the home page), `wrong-domain.spec.ts` and `resolve-host.spec.ts` in `api/src/agents/seo/crawl/`.