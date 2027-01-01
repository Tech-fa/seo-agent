# AI assistants (FR-SEO-TECH-09, FR-SEO-DATA-11)

The view `ai-visibility` answers two questions: can AI services read the site, and do they send visitors?

## Crawler access

- Every technical crawl checks `robots.txt` for the crawlers in `crawl/ai-crawlers.ts`. Each name and use comes from the provider's own documentation, linked in that file.
- Two groups, because an owner may want different rules for each: **search and answers**, and **model training**. A crawler that does more than one thing has a note.
- The check covers every address the crawl knows, also those the pack itself may not read. **Allowed**: none is blocked. **Blocked**: all are. **Partly blocked**: some are.
- A crawler that is not listed follows the rules for all crawlers (`*`). Without those it is allowed. Applebot first follows the rules for Googlebot, as Apple documents. Amzn-SearchBot may follow rules that allow other search crawlers. Amazon does not say which, so the table shows the rules for all crawlers with a note, and there is no finding for it.
- No `robots.txt` (4xx) means no rules. With a server error or 429 the access is **Unknown**. It is also **Unknown** when the home page redirects to another host, such as from `acme.example` to `www.acme.example`: this `robots.txt` is then not the one that counts, and the crawl does not follow the site there.
- When a search or answer crawler is blocked from every page, the crawl adds one low `robots` finding, a recommendation. Not for model training, which is the owner's choice, and not for crawlers that may ignore `robots.txt`.
- Nothing here changes `robots.txt`.

Not listed: Googlebot and Bingbot (ordinary search crawlers) and CCBot (Common Crawl does not describe it as an AI crawler).

## Visits

- The daily GA4 job also asks for sessions and key events by date, landing page, session source and session medium. The first run reads 16 months, later runs replace the last days.
- `analytics/ai-assistants.ts` decides which source is which assistant, by its host. Sources that GA4 itself marked with the medium `ai-assistant` count too, also when the list does not know them.
- `seo_ai_visit_days` has a row for each date, page and assistant. For the view, `seo_ai_visit_sources` has the total of each assistant over 28 days, and `seo_ai_visit_pages` the 100 landing pages with most visits.
- Zero key events read "not measured" while the site does not record its leads: see `lead-tracking-spec.md`.
- A failure of this pull does not stop the pull of landing pages, or the other agents. The job reports it at the end.
- **Referrals undercount AI visits.** Many arrive without a source, and AI answers in Google Search count as Google. The view says so.

## Verification

- `api/test/ai-visibility.int-spec.ts`, `api/src/agents/seo/crawl/robots.spec.ts`, `web/src/components/widgets/TableWidget.spec.ts`. No live Google and no live site.
