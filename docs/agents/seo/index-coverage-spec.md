# SEO index coverage (FR-SEO-IDX-01–05)

Pack implementation lives under `api/src/agents/seo/index-coverage/`.

## Behaviour

- **Coverage report (`seo.index_report`):** Compares live sitemap URLs, the latest technical crawl (`seo_pages`), and URL Inspection snapshots (`seo_index_state`). Categories: in sitemap but not indexed (with Google `coverageState`), indexed but not in sitemap, orphans (crawled, not in sitemap), soft 404s (Google verdict or thin not-found 200s from crawl), and parameter-duplicate URL groups. Persists `seo_index_coverage`. Within the daily inspection quota (1,800/property, D1), re-inspects URLs oldest-first before building the report: those in the sitemap, and those listed as indexed but not in the sitemap or as a soft 404 by Google's verdict. A deleted page therefore leaves these lists once Google no longer has it. Only inspections of the current Search Console property count.
- **Decisions (`seo.index_decide`):** `{ url, decision: index|exclude, reason }` for URLs in **sitemap not indexed**; refuses missing reason or unknown URLs. **Exclude** writes an `index-exclude` recommendation finding. Excluding the same URL again updates its open finding; a later **index** decision marks it fixed.
- **Sitemap submit:** Daily job `sitemap-stale-submit` submits when content hash changed since last submission, or last Search Console read had errors and is older than 7 days (`seo_sitemap_tracking`). Uses Search Console API (`seo.sitemaps_submit` path).
- **Request indexing (`seo.index_request`, task `request_confirm_indexing`):** For URLs with an **index** decision, HTTP 200, indexable (no `noindex`), in the sitemap, within **10/day** `seo.indexRequest` budget (D2). Drives Search Console in Chrome (inspection bar → Request indexing). Creates `seo_index_followups` and re-inspects via API daily for up to 7 days (`index-followups` job). A failure is stored for its agent, shown in the `index_state` summary, and does not stop the other agents. When the account no longer has the property, the agent waits with `no_property`.
- **Changed pages:** The daily job `changed-page-inspections` inspects the page of each observed change until Google's first crawl after it went live is known (FR-SEO-RANK-03), because Google tells the latest crawl only. It skips a page already inspected that day, stays within the daily inspection quota, and does nothing without a Search Console connection. A page that Google refuses does not stop the others; the failure is shown in the `index_state` summary.
- **Summary provider `index_state`:** Text summary from the latest coverage report, pending follow-ups, and failures of the two daily inspection jobs.

## Collections

- `seo_index_coverage`, `seo_index_decisions`, `seo_index_followups`, `seo_sitemap_tracking` (plus existing `seo_index_state`).
- Decisions, follow-ups and inspections are kept for each agent and URL, so two agents on one site do not share them.

## Verification

- Unit: `api/src/agents/seo/index-coverage/*.spec.ts` (AC-1–AC-4).
- Manual: `docs/verification/WI-3026.md` (AC-5, real Chrome request-indexing flow).