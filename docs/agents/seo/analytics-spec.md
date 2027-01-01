# SEO GA4 analytics (FR-SEO-DATA-05)

Pack code: `api/src/agents/seo/analytics/`.

## Property link

- Lists GA4 properties via Admin API `accountSummaries` (and web stream `defaultUri` when needed).
- Suggests the property whose web stream matches the instance profile domain; persists `ga4Property` in instance settings.

## Daily pull

- Data API `runReport` with dimensions `date`, `landingPagePlusQueryString` and metrics `sessions`, `engagedSessions`, `keyEvents`.
- Organic slice: filter `sessionDefaultChannelGroup` = `Organic Search`; total: no channel filter.
- Landing paths normalised (D2): lowercase host rules via path normaliser — query dropped, no trailing slash except `/`. The address variants of a page are added up. Sessions without a landing page stay apart as `(not set)`.
- First run: 16 months of history; incremental from 3 days before the last stored date (same pattern as Search Console). Every page of the answer is read. The pulled days are replaced as a whole; an answer without any rows replaces nothing.
- Store: collection `seo_analytics` (one row per instance × path × date, organic and total columns). Rows stored before the instance was part of the id are replaced at the next pull, which then covers 16 months again. Older rows stay as they are.
- Job: `ga4-analytics-pull` cron `0 6 * * *`.
- Tool: `seo.analytics_query` (read-only, shareable).
- Key events by event name are also read once a day, to tell "no leads" from "not measured": see `lead-tracking-spec.md`.
- Seed view: `landing-conversions`.

## Verification

- Unit: `api/src/agents/seo/analytics/ga4.spec.ts`, `landing-page-report.spec.ts`