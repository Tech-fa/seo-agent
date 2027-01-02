# SEO search reports (FR-SEO-DATA-07 and 08)

Pack implementation lives under `api/src/agents/seo/search-console/`.

## Pull

- The `search-console-pull` job first does the main pull (page × query × date, and the totals in `search-totals-spec.md`) of every agent, then the breakdowns of each.
- One request asks for which days Google has data. When Google is up to three days later than usual, the periods end on its last day; after a longer gap the days count as days without traffic.
- Four breakdowns, one request per day each: **device** (page × device), **country**, **appearance** (search appearance) and **image** (page, search type image). The others use search type web.
- A first pull reads 56 days, enough to compare 28 days with the 28 before. Later pulls read the new days and the three before them. Days older than 90 are deleted.
- The pages of each rich feature need a request per feature: at most 20 features and 100 pages, over 28 days.
- Requests go one after another: 225 the first time and 21 on a normal day, plus one for each rich feature (for a site with fewer than 25,000 rows a day). Google allows 1,200 a minute for a site. It also has a load quota, for 10 minutes and for a day, that it does not give in figures; requests by page weigh more. On a quota error the breakdowns that are left wait for the next day.
- Google returns at most 50,000 rows for a day and search type, so a day is read in at most two requests per breakdown.
- A breakdown that fails keeps the days it has. The others go on, the error is in `lastPullFailed` of its tool, and the next daily pull goes on from the last stored day, also after the app was stopped halfway.
- Another Search Console property starts the breakdowns again, without the old ones.

Collections: `seo_search_breakdowns`, one document per day and kind, and a document per kind, and one for the dates, in `seo_pull_state`.

## Tools

All are read-only and shareable. They look at the last 28 days with data and give `dataThrough`. Lists are cut to what the agent can read; `nextOffset` gives the rest.

| Tool | Answer | Not reported |
|---|---|---|
| `seo.search_devices` | Totals by device, and `weakOnMobile` | See below |
| `seo.search_countries` | Clicks by country, share of clicks, previous clicks | Previous clicks when the data does not cover both periods |
| `seo.search_appearance` | Clicks and impressions by rich feature, three pages each. A feature that is gone shows zero | Previous figures when the data does not cover both periods |
| `seo.search_images` | Image search totals and pages | |
| `seo.search_brand_split` | Clicks with and without the brand words, and the direction of non-brand clicks | A direction when the data does not cover both periods, with fewer than 30 non-brand clicks in both together, or for a difference that chance can give (three standard errors) |
| `seo.search_close_to_top` | Queries whose best page is at positions 4 to 10 | Pages with fewer than 100 impressions for the query |
| `seo.search_canonicals` | Pages for which Google chose another canonical than declared, from stored URL inspections | Pages Google gave no canonical for, and redirects that declare none |

### Weak on mobile

A page is compared when it has at least 200 impressions on mobile and on desktop. The rest of the site is all other such pages, so at least two are needed. What is normal there is the average by impressions or the middle page, whichever is easier on the page, and never that mobile should do better than desktop. A page is reported when either is true:

- **position:** its mobile position is behind its desktop position by at least 3 places more than on the rest of the site, with a desktop position of 20 or better.
- **clicks:** it has at most 70% of the mobile clicks expected from its desktop click rate and the difference that is normal for the site, at least 10 are missing, and the gap is at least three standard errors. The rest of the site needs at least 30 expected clicks at its desktop rates.

### Brand words

The owner sets `brandWords` in the settings. Capitals, accents, spaces and hyphens make no difference, and a word must match whole: "acme" does not match "acmeville". In scripts without spaces between words, and in Korean, the brand can be a part of a word. Endings in other languages, such as Finnish or Turkish cases, are not recognised: add those forms as brand words. Google hides rare queries; their clicks are in `hiddenQueryClicks`, not in either group.

## Limits

- Google counts per page in the device breakdown and per property in the country one, so their totals can differ.
- Rows of the main pull are stored without the property and the agent. After a change of property the brand split and the queries close to the top still include the old site until its days are out of the period, and two agents on one property take each other's rows.
- Countries are totals for the property, not for a page. Whether a country is one the business serves is for the agent to judge from the profile.
- Google's devices are desktop, mobile and tablet; it gives no reason for a difference.
- `seo.search_canonicals` knows only inspected URLs. `seo.index_report` inspects sitemap URLs, and indexed or soft 404 pages outside the sitemap, within the daily quota.

## Verification

- Unit: `search-reports.spec.ts`, `brand.spec.ts`.
- Integration: `api/test/search-reports.int-spec.ts` (a scripted Search Console, no live Google).
