# SEO agent: requirements specification (first agent pack)

| | |
|---|---|
| Document | Requirements for the SEO agent kind |
| Pack | `api/src/agents/seo/`, kind id `seo` |
| Version | 0.2, 2026-12-11 |
| Platform | `docs/platform-spec.md`. This spec only adds what is specific to SEO; workspaces, instances, loop, sessions, tools, connections, browser, mail, git, guard, approvals, change tracking and views are the platform's |
| Source | `seo-agent-brief.md`. Section 4 lists where this spec departs from the brief and why |

The SEO agent works as an SEO employee for a site whose source is in a git workspace. Foures is the first site. An SEO instance is the `seo` kind assigned to a site repo; "the site" below is that instance's workspace.

## 1. Pack contract

| ID | Requirement | P |
|---|---|---|
| FR-SEO-PACK-01 | The pack manifest shall require a git workspace with an origin, the Google connection with Search Console and Analytics read-only scopes, and the platform's browser, mail and git capabilities. | M |
| FR-SEO-PACK-02 | The settings schema shall hold: Search Console property, GA4 property, brand words, accepted hosts, budgets (page changes per day, new pages per week, outreach per day, indexing requests per day), measurement thresholds, and approval defaults (page change auto; new page, directory submission and outreach approve; request indexing auto). | M |
| FR-SEO-PACK-03 | The pack shall seed the task catalog of section 3 and register summary providers for rankings, findings, index state, changes under observation and the contact ledger. | M |
| FR-SEO-PACK-04 | The pack's headline metric for the home screen is 28-day organic clicks, from the property totals, with the trend against the previous 28 days. Both periods end at the last day with figures, as in the rankings summary. | S |

## 2. Requirements

### 2.1 Discovery (DISC)

| ID | Requirement | P |
|---|---|---|
| FR-SEO-DISC-01 | Discovery shall record the production domain with evidence (config file, canonical tags, CNAME, sitemap), the framework and rendering (static, SSR, SPA, mixed), where titles, meta descriptions, canonicals, JSON-LD and internal links are set, the sitemap source, the build command, and a page inventory mapping each public URL to its source files. | M |
| FR-SEO-DISC-02 | The pack shall match the domain to a Search Console property (domain property first, then URL prefix); with no match the instance waits with the Google account that needs access. | M |
| FR-SEO-DISC-03 | Discovery runs again as a task when more than 20 files changed in the repo since the last discovery. | S |

### 2.2 Google data (DATA)

| ID | Requirement | P |
|---|---|---|
| FR-SEO-DATA-01 | The pack shall pull Search Console search analytics daily (page × query × date: clicks, impressions, CTR, position) for 16 months on first run, then incrementally from 3 days before the last stored date. Rows belong to one agent and one property: a change of property starts with a first run again, which removes the rows of the old one. | M |
| FR-SEO-DATA-09 | With each pull the pack shall also store daily totals by page and for the whole property, without the query, because Google leaves rare queries out of query rows. Page and property figures, the headline and verdicts use these totals; query rows are for work about queries. One comparison uses one source. | M |
| FR-SEO-DATA-02 | The pack shall list and submit sitemaps through the Search Console API. | M |
| FR-SEO-DATA-03 | The pack shall read a URL's index state with the URL Inspection API within its quota (2,000 a day per property; the pack keeps under 1,800). | M |
| FR-SEO-DATA-04 | The pack shall read Core Web Vitals field data (CrUX) and lab data from the PageSpeed Insights API. | S |
| FR-SEO-DATA-05 | When a GA4 property is linked, the pack shall pull organic and total sessions and key events by landing page daily. | S |
| FR-SEO-DATA-11 | When a GA4 property is linked, the pack shall pull sessions and key events from known AI assistants by landing page daily, and say that these undercount AI visits. | S |
| FR-SEO-DATA-06 | Data shown to the agent and to you states its freshness (Search Console lags about 2 to 3 days). | M |
| FR-SEO-DATA-07 | After the main pull, the pack shall pull daily totals by page and device, by country, by search appearance, and by page for image search. A breakdown that fails does not stop the main pull or the other breakdowns. | M |
| FR-SEO-DATA-08 | Read-only tools shall report pages that do clearly worse on mobile than the rest of the site does, clicks by country, rich features, image search, brand and non-brand queries, queries at positions 4 to 10, and pages for which Google chose another canonical. Small numbers are not reported as findings. | M |
| FR-SEO-DATA-10 | The daily pull and the indexing follow-ups shall run for each agent apart: a failure is stored for its agent, without secrets, shown in its summary, and does not stop the others. When Google refuses the property, the agent waits with `no_property` and the owner gets an email. | M |
| FR-SEO-DATA-12 | When a site has phone links, email links or forms but GA4 received no key event in 28 days, the pack raises a recommendation, and views and tool answers show "not measured" instead of zero. The agent never adds tracking code. | S |

### 2.3 Technical health (TECH)

| ID | Requirement | P |
|---|---|---|
| FR-SEO-TECH-01 | A crawl shall fetch `robots.txt` (and honour it), every sitemap, the URLs in them and internal links, politely (concurrency 4, 5 requests a second, 5,000 URLs). | M |
| FR-SEO-TECH-02 | For each URL the crawl records status, redirect chain, canonical, meta robots and `X-Robots-Tag`, title, meta description, H1, headings, internal links and JSON-LD; SPA pages are rendered in Chrome. | M |
| FR-SEO-TECH-03 | The crawl flags duplicate and missing titles and descriptions, broken internal links, redirect chains over one hop, canonicals to non-200 URLs, and invalid JSON-LD (parse errors and missing required properties for common types). | M |
| FR-SEO-TECH-04 | Each crawl is diffed against the previous one into new and resolved findings. | M |
| FR-SEO-TECH-09 | Each crawl checks which documented AI crawlers `robots.txt` allows, search and answer crawlers apart from model training crawlers. The pack never changes `robots.txt` for this. | S |
| FR-SEO-TECH-05 | Findings have severity, URL, evidence and state (open, fixed, accepted); findings the guard forbids fixing (canonical, redirect, noindex, robots, server status) are recommendations to you. | M |
| FR-SEO-TECH-06 | Page experience checks mobile rendering (screenshot at 390 × 844, overflow and tiny text) and Core Web Vitals for the important URLs. | S |
| FR-SEO-TECH-07 | For a site that marks up its own local business (any type below `LocalBusiness`), the crawl recommends useful missing details and a Google Business Profile link, and flags differing names, addresses and phone numbers and reviews of the business itself. | M |
| FR-SEO-TECH-08 | The crawl compares the addresses the site gives for itself (canonical, Open Graph, Twitter, JSON-LD, sitemap, `robots.txt`) with the profile's domain, and checks that the other `www` form redirects to it in one step. It reports one finding per wrong host, higher when the host does not exist; the owner can accept a host in the settings. | M |

### 2.4 Index coverage (IDX)

| ID | Requirement | P |
|---|---|---|
| FR-SEO-IDX-01 | The pack lists: in sitemap but not indexed, indexed but not in sitemap, orphans, soft 404s and parameter duplicates, each with evidence. | M |
| FR-SEO-IDX-02 | For a URL that is not indexed the agent records a decision (index or exclude) and its reason; exclude becomes a recommendation. | M |
| FR-SEO-IDX-03 | The pack submits a sitemap when its content changed since the last submission, or its last read shows errors and is older than 7 days. | M |
| FR-SEO-IDX-04 | For a URL decided index, the agent may request indexing in the Search Console UI through Chrome, within the daily budget. | S |
| FR-SEO-IDX-05 | After a request, the URL is re-inspected daily until indexed or 7 days. | M |

### 2.5 On-page (ONP)

| ID | Requirement | P |
|---|---|---|
| FR-SEO-ONP-01 | The agent reviews title, meta description, H1, headings and internal links of important URLs (ranked by clicks, impressions and key events). | M |
| FR-SEO-ONP-02 | A title or meta description is rewritten only when its CTR on its main queries is below 70% of the site's median CTR for the same position band, with at least 200 impressions in 28 days; the rewrite keeps the main query terms. | M |
| FR-SEO-ONP-03 | The agent may add missing structured data that matches visible content, of a type the page qualifies for; it must validate. | M |
| FR-SEO-ONP-04 | The agent may add up to 3 internal links per change from strong pages to a page that should rank, with descriptive anchors, or fix a broken internal link to the correct live URL. | M |
| FR-SEO-ONP-05 | For two pages competing on the same query, the agent picks the page to keep and differentiates the other with titles, headings and links, without changing either URL; consolidation by redirect is a recommendation. | S |
| FR-SEO-ONP-06 | An on-page change without the evidence from the pack's tools stored on the run is refused. | M |
| FR-SEO-ONP-07 | The agent finds existing pages that lose clicks, impressions or weighted position beyond the rest of the site, over two equal periods, with the queries behind it. Pages that changed recently, pages with too few impressions and pages whose searches moved to another page are left out. | M |

### 2.6 New pages (NEW)

| ID | Requirement | P |
|---|---|---|
| FR-SEO-NEW-01 | The agent finds query clusters with at least 100 impressions in 90 days where the best page ranks beyond 10 or does not cover the cluster; it never invents search volume. | M |
| FR-SEO-NEW-02 | Before writing, an intent check refuses a cluster an existing page already covers. | M |
| FR-SEO-NEW-03 | A new page follows the site's conventions, has unique, substantive content (at least 300 words of body copy, no paragraph shared with another page), a unique title and H1, a meta description, at least 2 internal links in, and a sitemap entry. Template pages that only swap a place or keyword are refused. | M |
| FR-SEO-NEW-04 | New pages go through approvals by default and the weekly budget. | M |
| FR-SEO-NEW-05 | A new page is live only when it returns 200, is indexable and is in the live sitemap. | M |
| FR-SEO-NEW-06 | Before writing a new page, the agent collects real proof for the topic. With too little, it asks the owner and waits, or chooses another task. The approval shows the source of each factual claim and marks any without one; nothing is invented. | M |

### 2.7 Authority and outreach (OUT)

| ID | Requirement | P |
|---|---|---|
| FR-SEO-OUT-01 | The pack snapshots the Search Console Links report (export through Chrome; there is no API) and diffs snapshots for new and lost referring domains. | S |
| FR-SEO-OUT-02 | The agent records directory candidates with relevance and editorial-review evidence; paid dofollow placements, link exchanges, article directories and generic link directories are refused. | M |
| FR-SEO-OUT-03 | The agent finds pages that name the brand without linking, with a contact, without scraping Google results. | S |
| FR-SEO-OUT-04 | Directory submissions and outreach emails are drafts through approvals by default; approved submissions are filled in Chrome and approved emails are sent with the platform mail tool. | M |
| FR-SEO-OUT-05 | Outreach follows the platform contact ledger with the SEO rule: one first contact per domain, one follow-up after 7 days with no reply. | M |

### 2.8 Ranking evaluator (RANK)

| ID | Requirement | P |
|---|---|---|
| FR-SEO-RANK-01 | The evaluator's baseline is 28 days before the change: clicks, impressions and impressions-weighted position for each query with at least 10 impressions on the changed page, and in total. The page address is brought into the full form that Google uses (`https://WWW.example.com` becomes `https://www.example.com/`, without `#…`) for the baseline, the crawl, the control and the verdict. | M |
| FR-SEO-RANK-02 | A change is live when the live page (rendered in Chrome for SPA sites) shows the changed element; checked every 15 minutes for 48 hours, then the change is stuck and you are told. | M |
| FR-SEO-RANK-03 | The window starts at Google's first crawl after live (URL Inspection), or 7 days after live while no crawl is known, and lasts 21 days. A first crawl found later moves it once; later crawls never do. The page is inspected daily until its first crawl is known. | M |
| FR-SEO-RANK-04 | Verdict: revert when the page's weighted position worsens by more than 3 beyond the control (the site's unchanged pages over the same days) or its clicks fall by more than 25% beyond the control, with at least 100 impressions in the window; inconclusive with fewer, when the control has no impressions before or after the change, or when the Search Console property changed after the commit; keep otherwise, also when the page had no impressions before the change, because it had no position or clicks to lose. For a new page: revert only if an existing page loses more than 25% of clicks beyond the control on the same queries. | M |
| FR-SEO-RANK-05 | The before-and-after (per query numbers and daily series) is written to the change and shown as a view; the instance has an overview view of clicks, impressions, position and key events with change markers. | M |

### 2.9 SEO guard rules (SAFE)

| ID | Requirement | P |
|---|---|---|
| FR-SEO-SAFE-01 | Allowed changes: titles, meta descriptions, headings and body copy of a page being differentiated or a new page, internal links, adding structured data, new pages. | M |
| FR-SEO-SAFE-02 | Mandatory guard rules refuse a diff that changes the URL of a page with impressions in the last 90 days, adds or widens a `Disallow` in `robots.txt`, adds `noindex`, deletes a page or removes it from the sitemap, changes or removes a canonical, adds a redirect, adds tracking code to an existing file, or touches files outside the profile's page, content and sitemap sources (a `newPage` change may add one page file next to a known page, of the same type). | M |
| FR-SEO-SAFE-03 | The pack never disavows links, never calls the Indexing API, and the browser refuses Google search result URLs for SEO instances. | M |
| FR-SEO-SAFE-04 | A mandatory guard rule refuses a phone number, address, opening hours or service area that is neither on the site nor given by the owner; the agent asks instead. | M |

## 3. Seed catalog

- **Technical health:** crawl the site; flag duplicates and missing tags; find broken internal links; validate schema; check page experience; diff against the last crawl.
- **Index coverage:** compare sitemap with index state; decide indexing for a missing URL; submit a stale sitemap; request and confirm indexing.
- **On-page:** review an important URL; review a declining page; rewrite a weak title or meta description; add missing schema; add internal links; resolve cannibalization; review the search data.
- **New pages:** find a gap cluster; write one new page and link it.
- **Authority:** snapshot links and diff; find a qualifying directory; find unlinked mentions; draft outreach; follow up once.
- **Measurement:** recheck changes under observation (verdicts and reverts run through the platform); write the before-and-after.
- **Housekeeping:** rediscover the site; answer your messages.

## 4. Changes from the brief, and why

1. **Rankings from the Search Console API, not Chrome.** Searching Google to read positions breaks its terms and is personalised; the API gives clicks, impressions, CTR and position per page and query for 16 months. Chrome stays for actions with no API.
2. **Reverts need a window and a control.** Positions move daily and Google needs days to recrawl; a change is judged after it is live and recrawled, over 21 days, against a baseline and the site's unchanged pages, one change per page at a time.
3. **Pacing and budgets.** Many edits in a short time make measurement impossible; tasks have cooldowns and each instance has budgets.
4. **Approval by default for outreach, directories and new pages.** Spam complaints hurt your Gmail account and brand, low-quality directories are a link scheme, and mass-produced pages are scaled content abuse.
5. **Safety on the diff.** The platform commits after the guard; the agent cannot commit or push.
6. **Committing only on the publish branch with a clean tree**, so your own work in the same repo is never swept into an agent commit.
7. **Technical fixes become recommendations** where the allowed list forbids them (canonicals, redirects, noindex).
8. **Gap finding uses only the site's data.** Search Console shows only queries you already appear for.
9. **New and lost links need snapshots.** The Links report has no API and no dates.
10. **Core Web Vitals are CrUX field data**, not laptop lab numbers.
11. **A change counts only when live**, checked on the rendered page.
12. **No Indexing API**; Google supports it only for job postings and livestreams.

## 5. Open questions and proposed values

| # | Question | Proposed |
|---|---|---|
| Q1 | Default budgets | 2 page changes a day; 1 new page a week; 3 outreach a day; 10 indexing requests a day |
| Q2 | Allow adding a missing self-referencing canonical, or a 301 for a broken URL with backlinks? | No in version 1: recommendations only |
| Q3 | Paid backlink data (Ahrefs, Semrush, Moz)? | No in version 1 |
| Q4 | Keyword volume source for gaps? | No in version 1 |
| Q5 | Measurement thresholds | As FR-SEO-RANK-04 |
| Q6 | Foures repo path and publish branch | You paste it in the console (WI-3031) |
