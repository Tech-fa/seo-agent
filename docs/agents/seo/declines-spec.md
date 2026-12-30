# Declining pages (FR-SEO-ONP-07)

`seo.rankings_declines` finds existing pages that lose search traffic. It reads the stored Search Console rows and changes nothing.

## Periods

- The last `weeks` whole weeks (4 by default) up to the last day with data, against the same number of weeks before.
- `compareWith: last_year` compares with the same weeks 52 weeks earlier, so the days of the week match. This finds slow losses.
- When the data goes back that far, a drop against the weeks before also shows the numbers of last year, so a season can be recognised.
- If the data does not cover the earlier period, the tool says so and compares nothing.

## When a page declines

The limits are the measurement thresholds of the agent, as in the ranking evaluator. A page needs at least 100 impressions in the earlier period, and one of:

| Reason | Rule |
|---|---|
| Clicks | The drop is over 25 percentage points more than the drop of the rest of the site |
| Impressions | The same, for impressions |
| Position | Over 3 positions worse than the rest of the site |

- **The rest of the site** is every other page that did not change in either period. When it grew, it counts as unchanged: a page that stayed the same lost nothing. Under 30 clicks it says nothing about a trend and is not used for clicks.
- **Chance.** A drop in clicks or impressions must also be over three times what chance does to a count. From 9 to 3 clicks is no decline, from 30 to 10 is.
- **Position** uses only the queries of both periods, each weighed by the smaller of its two impressions. Otherwise a page that starts to show for new queries at a low position would seem to fall.
- A page with a change under observation is left out, because the evaluator judges it. That is any pushed change that is not complete.

## Answer

The page that lost most clicks comes first. Each has its reasons, the numbers of both periods, the drop of the rest of the site, and up to three queries that lost most. The answer stays under the 2,000 characters that the platform keeps: `decliningPages` is the number found, `shownPages` the number shown.

Google leaves rare queries out of rows by query, so the numbers can be lower than in Search Console.

## Task

`review_declining_page` picks one page and reviews it with the on-page tools. It has no tool to edit. An edit is made by the existing tasks, with the same guard, approvals, budgets and observation as before. `seo.rankings_declines` does not count as evidence for the guard.

## Verification

- `api/src/agents/seo/declines/find-declines.spec.ts`, `api/test/rankings-declines.int-spec.ts`
