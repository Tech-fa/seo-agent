# SEO new pages (FR-SEO-NEW-01–05)

Pack code: `api/src/agents/seo/newpage/`.

## Tools

| Tool | Purpose |
|---|---|
| `seo.newpage_gaps` | Cluster queries from stored Search Console rows (90 days, ≥100 impressions) where the best page ranks beyond 10 or title/headings miss main terms. Never adds outside volume. |
| `seo.newpage_intent_check` | Refuses when an existing page already covers the cluster; names `coveringPage`. |
| `seo.newpage_proof` | Collects the real proof for a topic and answers `write` or `ask_owner`. Each item has an id to cite, made from its content, so it is the same in every check. Long texts are cut in the list; pass `id` to read one in full. |
| `seo.newpage_ask_owner` | Queues specific questions for the owner when there is too little proof. |

Clustering joins queries that share a significant token and at least one ranking page.

## Guard

Pack rule `newpage-quality-gate` applies to `git.propose` with change kind `newPage` (or `seo.newPage`): ≥300 words, unique title and H1, meta description, ≥2 internal links in, sitemap entry, no shared paragraphs, and shingled Jaccard similarity ≤80% (5-word shingles, D1).

The title and H1 are checked in plain HTML and Markdown files. In template files (such as `.vue`, `.astro`, `.njk`, or HTML with `{{ }}`) a layout can supply them, so there they are not required.

Markdown pages (`.md`, `.markdown`) go through the same checks:

- The title and description are the `title` and `description` of the YAML (`---`) or TOML (`+++`) front matter. JSON front matter, `excerpt` and `summary` are not read.
- The H1 is the `#` heading. A page without one passes only when most Markdown pages of the site have a title and no heading, because such a site prints the title as the H1.
- Links to the page may use its address or its `.md` file, also through the link helpers of Jekyll (`relative_url`, `link`, `baseurl`) and Hugo (`ref`, `relref`). MDX is not read.

A link counts with or without a trailing slash, a query or an anchor. The guard sees every file in a new folder, not only the folder.

Pack rule `outside-sources` refuses files that the discovery profile does not list. Discovery lists only files that exist, so a change of kind `newPage` may also add one page file that is not listed. It must be in the same folder, with the same extension, as a source file of a page in the profile. It must be the only page the change adds, and the targets must name its address, so that the quality gate checks it. A second unlisted file, a file in another folder, a file of another type, a code file that is no page, and a change to an existing unlisted file are still refused. The rule is checked again when the approved draft is applied.

Pack rule `newpage-missing-proof` applies to every page file a pass adds, whatever change kind it is given. Parts of a page (components, partials, files without a title or H1) need no proof of their own. Legal, error and thank-you pages need none either when they are not proposed as `newPage`, but the owner still sees them. A page that appears only because a data file or a route changed is not recognised unless the change kind is `newPage`. The title, H1 and address of the page must name a topic for which `seo.newpage_proof` found enough proof in this run. A page that also names a topic with too little proof is refused. A mention in the body does not count.

## Real proof

- **Topic:** the words in more than half of the cluster queries, without generic search words such as "best" or "cost". Forms of one word count as one (plumber, plumbing). Questions and answers belong to a topic when the words match or the clusters share a query, so a cluster that grows keeps its history.
- **Where proof comes from:** owner answers for the topic, then the source files of the profile pages **as committed** (uncommitted edits do not count): projects, photos (alt text), testimonials, prices, FAQs and facts with a number. HTML, JSON-LD, Markdown and the template of single-file components are read. JSX, component props and text loaded from data files are not, so such a site may be asked for proof it already shows. Languages written without spaces, such as Chinese, are not split into words.
- **Relevance:** the item or its heading mentions a topic word, and the item with its page title, H1 and path mentions all of them.
- **Enough:** at least two different items, one of them first-hand (project, testimonial, price or owner answer). A photo counts as the second item only, because its alt text is all that can be read. Icons, invitations to click and copies of the same review do not count, and a market average is a fact, not a price. An answer such as "no" or "we never did this" does not count either: an answer needs a price, or a sentence that is not a denial and has at least four words or a number. A good outcome ("without a complaint") is no denial, and neither is a customer quote of six words or more.
- **Too little:** `newpage_ask_owner` queues a `seo.newPageQuestion` approval, and `write_new_page` waits (rule `newpage-open-question`) while other tasks go on. Answers are stored in `seo_newpage_answers` and count as proof on the next pass. A rejected question closes the topic, and so do answers that only say no. When the caller passes `bestPage`, both tools name it as the page to improve instead.

## Claims on the approval

`git.propose` takes `claims: [{ text, source? }]`. Before the commit, the pack (`claimReviewer`) checks each one and searches the change for claims the agent left out: numbers, quotes, testimonials, ratings, photo descriptions, qualifications, results and places the business serves. It also reads tooltips, screen-reader labels, descriptions for shared links and the text in JSON-LD. It reads every page the change adds or edits, and for an edited page reports only what is new. The approval shows every claim as one of:

| Status | Meaning |
|---|---|
| `sourced` | The cited proof has the same numbers, quotes, names and qualifications and nearly all of the words, or a page in git already said it word for word. A testimonial must match word for word |
| `no_source` | Listed without a known source |
| `source_mismatch` | The cited proof does not say all of this |
| `not_listed` | Found in the change, but not listed by the agent |
| `not_checked` | A changed file whose text the check cannot read: code, data, or a template with expressions or components |

A new page always goes to the owner, even when `repo.change` is set to `auto`. The check compares words and numbers. It does not understand meaning, and its lists of qualification and number words are English only, so it can miss a claim and the owner still reads the page.

## Eligibility

Rule `newpage-weekly-slot` blocks `write_new_page` when a pending new-page approval or a new-page change exists in the last seven days. Task limits use budget key `newPage` (one per week by default).

## Live check

`seo.newPage` changes use `api/src/agents/seo/evaluator/live-check.ts`: HTTP 200, indexable, and URL present in `seo_sitemap_urls` (or crawl facts).

## Tasks

Seed tasks `find_gap_cluster` and `write_new_page` call the tools above, then `git.propose` with kind `newPage`.

## Verification

- Unit: `api/src/agents/seo/newpage/newpage.spec.ts`, `quality-gate.spec.ts`, `newpage-flow.spec.ts`, `newpage-live.spec.ts`, `proof.spec.ts`, `claims.spec.ts`, `proof-flow.spec.ts`, `new-files-flow.spec.ts`
- Manual: `docs/verification/WI-3029.md`