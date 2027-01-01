# Declining pages (FR-SEO-ONP-07)

`seo.rankings_declines` finds existing pages that lose search traffic. It reads the stored Search Console rows and changes nothing.

## Periods

- The last `weeks` whole weeks (4 by default), against the same number of weeks before. The last day is the last one that Google had data for at the last pull. Days without any row count too, so a site that vanished from search shows.
- `compareWith: last_year` compares with the same weeks 52 weeks earlier, so the days of the week match. This finds slow losses that no month shows.
- When the data goes back that far, a drop against the weeks before also shows the clicks of both periods a year earlier (`lastYear`), so a season can be recognised. It is null for a page that had no rows then.
- If the data does not cover the earlier period, the tool says so and compares nothing.

## When a page declines

The limits are the measurement thresholds of the agent, as in the ranking evaluator. A page needs at least 100 impressions in the earlier period, and one of:

| Reason | Rule |
|---|---|
| Clicks | The drop is over 25 percentage points more than the drop of the rest of the site |
| Impressions | The same with 50 points, and clicks did not rise by more than chance. Impressions vary more, and losing them costs less |
| Position | Over 3 positions worse than the rest of the site, from position 20 or better, and clicks did not rise by more than chance |

- **The rest of the site** is the page in the middle (the median) of all pages without a change since the start of the earlier period. One large page, or several that fall together, hardly move it. With fewer than five pages with enough data it is the sum of the other pages. When the rest grew, it counts as unchanged: a page that stayed the same lost nothing.
- **Usual differences.** From five pages on, a drop must also be over twice the usual difference between pages of this site (three times for a position).
- **Chance.** A drop in clicks or impressions, or a rise in clicks, must be over three times what chance does to a count. From 28 to 10 clicks is no decline, from 30 to 10 is. A page with about 10 clicks or fewer is never reported for clicks.
- **Position** uses only the queries of both periods, each weighed by the smaller of its two impressions. Otherwise a page that starts to show for new queries at a low position would seem to fall.
- **Spellings.** `/a`, `/a/` and `/a#part` are one page. Addresses with another query string are other pages.

Not reported as a decline:

- **Pages that changed recently:** a pushed change that is not complete, or one whose window touches the last period. The evaluator judges these, and a change that was just reverted needs time.
- **Pages whose searches moved.** When other pages of the site won at least half of the loss on the same queries, the site did not lose it. They are named in `moved`, with the page that won most. A page that only fell in position kept its searches, so it is never called moved.

## Answer

`site` has the totals of all pages: when most pages fall, no single one stands out, and this shows it. Then the page that lost most clicks first, each with its reasons, the numbers of both periods, the drop of the rest, and up to three queries that lost most. The answer stays under the 2,000 characters that the platform keeps, unless one address alone is longer. `decliningPages` is the number found, `shownPages` the number shown, and `skip` shows the next ones.

## What to expect

In a simulation (28 days, no real change), pages varied by about 12% and queries by 20% between periods. On 300 pages this gave 1.6 false reports a run, on 15 pages one in ten runs. A page that lost 60% was found in 95% and 64% of the runs. A loss of 40% was found in 30% and 12%: it is hard to tell from the usual differences. A report is a reason to look, not proof.

Google leaves rare queries out of rows by query, so the numbers can be lower than in Search Console.

## Task

`review_declining_page` picks one page and reviews it with the on-page tools, at most every 72 hours. It has no tool to edit. An edit is made by the existing tasks, with the same guard, approvals, budgets and observation as before. `seo.rankings_declines` does not count as evidence for the guard.

## Verification

- `api/src/agents/seo/declines/find-declines.spec.ts`, `api/test/rankings-declines.int-spec.ts`
