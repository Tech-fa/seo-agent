# SEO on-page evidence and guard (FR-SEO-ONP-01–06)

Pack code: `api/src/agents/seo/onpage/`.

## Tools

| Tool | Purpose |
|---|---|
| `seo.onpage.importantUrls` | URLs ranked by 28-day clicks, impressions, then GA4 key events when present ("not measured" when the site does not record its leads) |
| `seo.onpage.review` | Title, meta, H1, headings, internal links, JSON-LD types from latest crawl |
| `seo.onpage.ctrGap` | Main queries vs site median CTR in the same position band; weak below 70% with ≥ 200 impressions in 28 days |
| `seo.onpage.linkCandidates` | Up to 3 strong sources not already linking, matched by shared queries and headings |
| `seo.onpage.cannibalization` | Pairs with ≥ 50 impressions each alternating as best page ≥ 5 days |

Position bands: 1–3, 4–10, 11–20, 21+.

## Guard

Pack rule `onpage-missing-evidence` refuses `git.propose` with change kind `page` when any target URL lacks a successful `seo.onpage.*` evidence tool call on the same run (`missing_evidence`). The platform passes `runToolCalls` on the guard supplement via `ProposeInput.runId`.

## Tasks

Seed tasks `review-important-url`, `rewrite-title-meta`, `add-missing-schema`, `add-internal-links`, and `resolve-cannibalization` call evidence tools, edit profile source files, and `git.propose` with kind `page` and URL targets.

## Verification

- Unit: `api/src/agents/seo/onpage/onpage-evidence.spec.ts`, `evidence-gate.spec.ts`
- Manual: `docs/verification/WI-3028.md`