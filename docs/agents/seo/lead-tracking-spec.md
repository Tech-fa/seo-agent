# SEO lead tracking check (FR-SEO-DATA-12)

Many sites record page views only. Zero key events then reads as "this page brings no leads" when nobody is measuring. Pack code: `api/src/agents/seo/lead-tracking/`.

## What is compared

1. **Lead actions on the site.** Every crawled page stores `leadActions`: `tel:` links, `mailto:` links (also those Cloudflare hides) and forms. A number or address written in several ways is one action. A form counts when a visitor writes about themselves in it. Search, sign-in, password reset and comment forms do not count, nor do forms with only drop-downs, tick boxes, amounts, price filters or coupon codes.
2. **Key events in GA4.** Job `ga4-analytics-pull` asks once a day for every event name with its count and its key events, over 28 days, today included. When GA4 fails, the last answer for the same property stays for 7 days. The sessions pull still runs, and the job reports the failure at the end.

When a crawl cannot read a page that carried a lead action (403, 429 or 5xx), what was known stays, so an outage does not settle the finding.

The comparison runs after either one changes and is stored in `seo_lead_tracking`, one record per instance.

| Status | Meaning | Finding | Zero key events shown as |
|---|---|---|---|
| `tracked` | GA4 received key events | none (an open one is fixed) | 0 |
| `not_tracked` | Lead actions, no key events | open | not measured |
| `no_lead_actions` | No key events and no lead action found | none (an open one is fixed) | not measured |
| `not_crawled` | No key events, and no crawl has looked for lead actions | unchanged | not measured |
| `no_property` | No GA4 property linked: cannot be checked | unchanged | not measured |
| `not_checked` | No GA4 answer for the linked property in the last 7 days | unchanged | not measured |

## Finding

One `lead-tracking-missing` finding per site, medium, always a recommendation. Its evidence lists each action with its pages (at most 20 actions and 20 pages each, with the full `leadActionCount` and `pageCount`) and how to fix it. When GA4 already receives an event such as `form_submit`, the fix is to mark it as a key event, with no code.

A crawl alone cannot settle this finding, so `seo.crawl_run` does not count it as new or resolved and `seo.crawl_diff` does not list it. `seo.findings_list` puts it last and in brief: tool answers are cut at 2,000 characters.

## The agent does not add tracking code

It can need visitor consent. The mandatory guard rule `tracking-code-add` refuses a change that adds Google, Meta, Matomo, Clarity, Hotjar, LinkedIn or TikTok tracking code to an existing file or in a new script file. Moving or removing it passes, and so does a new page, because it may carry the tag its siblings have. It reads known calls, addresses and components; it cannot see tracking through a helper with another name, or a component added as a new file.

## "Not measured"

- `seo.analytics_query` and `seo.onpage_important_urls` return `"not measured"` in place of a zero, with `keyEventTracking` giving the reason. A figure above zero is always kept.
- `store.read` and views do the same through `unmeasuredFields` on the viewable collection (see `docs/views-spec.md`), for landing pages and for visits from AI assistants.
- `seo.lead_tracking_report` (read-only, shareable) gives the status, the fix and the actions. The seed view `landing-conversions` shows the same advice, and each pass summary has one line about it.

## Limits

- Forms are told apart by their fields and by the names common site builders use, so an unusual one can be read wrongly. The finding names each form.
- Forms inside an iframe (embedded form services), and phone numbers or addresses that are plain text, are not found. Neither is anything a script adds to a page that already has a title, because only pages without a title are rendered in Chrome.
- Any key event counts as tracking, even one that is not a lead. The answer names the events so the owner can judge.
- The check covers the whole property. When one property serves several sites, a key event on another site counts.
- The status describes the last 28 days and applies to all stored days. Zeros from before tracking started read 0 once it works.
- A page that keeps answering 403 keeps the finding open. A page the crawl no longer finds at all counts as gone.
- After the property is changed in settings, tools follow at once, and the text at the top of `landing-conversions` follows at the next daily run.

## Verification

- `lead-tracking/lead-actions.spec.ts`, `lead-tracking/lead-tracking.spec.ts`, `lead-tracking/tracking-code-gate.spec.ts`, `analytics/ga4-client.spec.ts`
- `api/src/core/views/views.query.spec.ts`, `web/src/components/widgets/ChartWidgets.spec.ts`, `web/src/components/widgets/DataWidgets.spec.ts`
