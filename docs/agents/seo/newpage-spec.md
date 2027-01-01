# SEO new pages (FR-SEO-NEW-01–05)

Pack code: `api/src/agents/seo/newpage/`.

## Tools

| Tool | Purpose |
|---|---|
| `seo.newpage_gaps` | Cluster queries from stored Search Console rows (90 days, ≥100 impressions) where the best page ranks beyond 10 or title/headings miss main terms. Never adds outside volume. |
| `seo.newpage_intent_check` | Refuses when an existing page already covers the cluster; names `coveringPage`. |

Clustering joins queries that share a significant token and at least one ranking page.

## Guard

Pack rule `newpage-quality-gate` applies to `git.propose` with change kind `newPage` (or `seo.newPage`): ≥300 words, unique title and H1, meta description, ≥2 internal links in, sitemap entry, no shared paragraphs, and shingled Jaccard similarity ≤80% (5-word shingles, D1).

The title and H1 are checked in plain HTML and Markdown files. In template files (such as `.vue`, `.astro`, `.njk`, or HTML with `{{ }}`) a layout can supply them, so there they are not required.

Markdown pages (`.md`, `.markdown`) go through the same checks:

- The title and description are the `title` and `description` of the YAML (`---`) or TOML (`+++`) front matter. JSON front matter, `excerpt` and `summary` are not read.
- The H1 is the `#` heading. A page without one passes only when most Markdown pages of the site have a title and no heading, because such a site prints the title as the H1.
- Links to the page may use its address or its `.md` file, also through the link helpers of Jekyll (`relative_url`, `link`, `baseurl`) and Hugo (`ref`, `relref`). MDX is not read.

A link counts with or without a trailing slash, a query or an anchor. The guard sees every file in a new folder, not only the folder.

## Eligibility

Rule `newpage-weekly-slot` blocks `write_new_page` when a pending new-page approval or a new-page change exists in the last seven days. Task limits use budget key `newPage` (one per week by default).

## Live check

`seo.newPage` changes use `api/src/agents/seo/evaluator/live-check.ts`: HTTP 200, indexable, and URL present in `seo_sitemap_urls` (or crawl facts).

## Tasks

Seed tasks `find_gap_cluster` and `write_new_page` call the tools above, then `git.propose` with kind `newPage`.

## Verification

- Unit: `api/src/agents/seo/newpage/newpage.spec.ts`, `quality-gate.spec.ts`, `newpage-flow.spec.ts`, `newpage-live.spec.ts`
- Manual: `docs/verification/WI-3029.md`