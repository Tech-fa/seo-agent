# SEO page experience (FR-SEO-TECH-06, FR-SEO-DATA-04)

Pack code: `api/src/agents/seo/experience/`.

## PageSpeed Insights

- API: PageSpeed Insights v5 (`runPagespeed`), mobile and desktop strategies.
- API key: `$APP_HOME/secrets.json` → `pageSpeedInsightsApiKey` via `IConnectionsService.getPageSpeedInsightsApiKey()` (packs do not read the secrets file).
- URLs: home page plus top 20 pages by Search Console impressions (`seo_rankings`).
- Store: collection `seo_psi` — CrUX field metrics (LCP, INP, CLS p75 and category, URL and origin ids) and Lighthouse lab category scores.
- Findings: poor or needs-improvement field metrics (Google CrUX categories `AVERAGE` / `SLOW`) in `seo_findings` as recommendations (`cwv-lcp`, `cwv-inp`, `cwv-cls`).
- Tool: `seo.psi.run`.

## Mobile rendering

- Viewport **390 × 844** in workspace Chrome (`browser.setViewport` + `browser.evaluatePage`).
- Flags horizontal overflow (`documentScrollWidth` > viewport) and text smaller than **12px**.
- Screenshot path stored on finding evidence.
- Thresholds for CrUX interpretation: LCP 2.5s / 4s, INP 200ms / 500ms, CLS 0.1 / 0.25 (decision D1).

## Verification

- Unit: `api/src/agents/seo/experience/psi.spec.ts`
- Integration: `api/test/mobile-check.int-spec.ts` (laptop Chrome, `RUN_BROWSER_INT_TESTS=1`)