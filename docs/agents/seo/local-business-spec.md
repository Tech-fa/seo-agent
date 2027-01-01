# SEO local business check (FR-SEO-TECH-07, FR-SEO-SAFE-04)

Checks the structured data and contact details of a site that belongs to a local business. Pack code: `api/src/agents/seo/local-business/`. It runs in every crawl.

## Types

Every value of `@type` counts, with or without `https://schema.org/`. The 151 types below `LocalBusiness` on schema.org, such as `Dentist` or `GeneralContractor`, follow the rules of `LocalBusiness`: `name` and `address` are required (`invalid-jsonld`).

## The site's own business

The checks need one local business that is the site's own: a node with a `LocalBusiness` type in the JSON-LD, preferably on the home page. Nodes that share its name, phone number or address belong to it, `Organization` nodes included. A site gets none of the findings below when it marks up no local business, only several unrelated ones, or more than three unrelated ones in all, as a directory does. A node whose `url` is on another site is another business.

## Findings

At most one of each per site (one per field for differences). All are recommendations.

| Category | Severity | When |
|---|---|---|
| `recommended-business-details` | low | `telephone`, `openingHoursSpecification`, `geo`, `areaServed`, `hasMap` or `sameAs` is missing. Marked "Recommended, not required". `siteShows` holds what the site already shows; where it is null, the owner must be asked. |
| `business-details-mismatch` | medium | The site shows different names, addresses or phone numbers. Lists each value with its pages. |
| `google-business-profile-link` | low | No page and no JSON-LD links to a business on Google. An address search, directions or an embedded map is not such a link. |
| `self-serving-reviews` | medium | `aggregateRating` or `review` on the business itself, or a review whose `itemReviewed` is the business. Google shows no stars for these. |

### What counts as a difference

- Phone numbers match without formatting, country code or extension. Addresses match when `Street` is `St` or a unit number or postal code is missing; unit numbers in the text of a page are not compared. Names match without `Inc.`, and `Acme Dental Kanata` matches `Acme Dental`.
- On pages, numbers come from `tel:` links, and, with addresses, from the header, the footer, `<address>`, microdata and the text of contact pages. Elsewhere in the text they may be someone else's. Fax numbers are left out.
- A number or address next to a known one in the same part of a page is a second line or branch: on that page, and everywhere if it is so on half of the pages that show it. So is one the business lists in `contactPoint`.
- Toll-free numbers are compared with toll-free numbers, local ones with local ones.
- A number or address in the text of one page is someone else's when the header or footer shows a known one, except on a page with `contact`, `nous-joindre` or `coordonnees` in its address. More than three unknown ones on a page make it a list of others.
- Names are compared between pages in one language and of one place. Numbered companies are left out.
- Two marked-up addresses are two places when they are on one page or have different `url` values. Three or more are always places.

## The agent never invents contact details

The mandatory guard rule `business-details-source` reads the contact details of each changed file before and after the change. It refuses a new phone number, address, opening hours, service area, position, map link or `sameAs` link that is in none of these:

1. the site's own files before the change,
2. what the last crawl saw on the pages, for sites with a CMS,
3. a message from the owner to this agent, or the owner's answer to a question about a new page (`seo_newpage_answers`).

It reads them from structured data and similar keys in HTML, JSON, JavaScript, PHP and YAML, from `tel:` and Google Maps links, and from the text: numbers after a word such as "call" or in the form `(613) 555-0100`, lines that name days and a range of hours, "proudly serving", "we serve" and "service areas:", and street addresses in a header, a footer, `<address>` or a contact page. Labels such as "Phone number", code in test folders, drawings, and structured data of a person, an event, a review, an article or a city are left alone.

The refusal tells the agent to ask: `run.report` with `needsYou`. The tasks `validate-schema` and `add-missing-schema` say the same.

## Limits

- Microdata and RDFa are read for phone numbers and addresses only, not as a business.
- An `Organization` with reviews is only reported on a site that also marks up a local business.
- Opening hours are not compared between pages. The guard checks days and times one by one, so a known time on the wrong day passes.
- The guard does not see a value that is put together by code, a bare number such as `613 555 0100` without a word before it, a street address elsewhere in the text, places after other words such as "serving", or a link to a social profile outside structured data.
- Without a day name, or with a date next to it, a range of hours in the text is not checked.
- It cannot tell whose number a text shows: a helpline after "call" is refused until the owner confirms it.
- Two location pages with different names and numbers, and no business on the home page, look like a directory and get no findings.
- A wrong number in the text of a single page is not reported when its header or footer shows the right one.
- The names, streets and postal codes that are read from text follow Canadian, US and UK patterns, in English and French.
- Whether a Google link opens the right business is not checked.

## Verification

`local-business/normalize.spec.ts`, `local-business/local-business.spec.ts`, `local-business/details-source-gate.spec.ts`.
