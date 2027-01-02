# Search Console totals (FR-SEO-DATA-09)

Google leaves rare queries out of rows by query, for privacy. Adding those rows up gives too few clicks, on a small site far too few. The pack therefore stores Google's own totals too.

| Collection | One row for | Use |
|---|---|---|
| `seo_rankings` | page, query, date | Work about queries |
| `seo_page_totals` | page, date | Clicks, impressions and position of a page; important pages; control and verdicts |
| `seo_site_totals` | date | The property: headline, overview and weekly email |

Google counts pages and the property differently. Page totals are never added up to stand for the property.

## Pull

- The daily `search-console-pull` job asks for all three. The first run reads 16 months, later runs start three days before the last day for which Google sent property totals. When Google is late or sends nothing, the next pull asks for those days again.
- They are stored together or not at all, so they always cover the same days.
- An existing installation pulls the totals the next time the app starts, also when it already pulled that day.
- For another Search Console property the totals start again.

## One source for each comparison

`totalsSource` chooses once for a whole comparison, by its first day. It gives `totals`, or `queries` when query rows are stored for days before the first day of the totals. Verdicts use that source for baseline, window, control and the daily series, and say which one in the evidence. The baseline is worked out again at the verdict, so changes already being observed are judged by one source too. Verdicts already given do not change.

- With query rows, a page is judged by the queries it had in the baseline, as before.
- A new page is judged by the clicks other pages lose on its queries. That, and its control, come from query rows for both periods.

## The days that are compared

Search Console is about three days late. The headline and the rankings summary compare the 28 days up to the last day with figures with the 28 days before, not the days up to today. `lastDayWithFigures` in `periods.ts` gives that day, also for `seo.rankings_declines`.

## Still from query rows

`seo.rankings_declines` needs the queries of a page to see whether its searches moved, so it compares query rows in both periods. Clicks without a visible query are missing there.

## Rows that are read

Nothing that is added up has a row limit. Reads ask for the days they need: 28 for the on-page tools, 90 for new-page gaps and the important pages of the experience tools.

## What the agent cannot see

`hiddenClickShare` is the part of the clicks for which Google does not name the query. It is in `seo.rankings_query`, in the rankings summary and, for the page, in the evidence of a verdict.

## Verification

- `api/test/search-totals.int-spec.ts` (a scripted Search Console, no live Google).
