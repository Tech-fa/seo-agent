# SEO authority and outreach

Implements FR-SEO-OUT-01 through FR-SEO-OUT-05 in `api/src/agents/seo/authority/`.

## Collections

| Local name | Store collection | Purpose |
|---|---|---|
| `links` | `seo_links` | Search Console Links export snapshots (referring domains) |
| `directories` | `seo_directories` | Qualified directory candidates |
| `mentions` | `seo_mentions` | Unlinked brand mentions with contacts |

## Tools

| Tool | Behavior |
|---|---|
| `seo.links_snapshot` | Chrome export of Search Console Links → `seo_links` |
| `seo.links_diff` | New and lost referring domains between snapshots |
| `seo.directory_qualify` | Record editorial directory; refuse paid dofollow, exchanges, article/generic directories |
| `seo.mentions_find` | Record brand mention without link + contact; no Google SERP sources |
| `seo.outreach_draft` | Pending approval with action type `seo.outreach`; send uses platform mail + contact ledger |
| `seo.directory_submit_draft` | Pending `seo.directorySubmission` approval with form plan |

## Approvals and ledger

- Both draft tools ask for approval with `ctx.services.requestApproval`. The store of a tool cannot write `approvals`.
- An outreach draft first passes `ctx.services.checkOutboundMail`: the same sender name, opt-out line and ledger checks as at sending. A refused draft creates no approval.
- Outreach drafts use action type `seo.outreach` (default approve, budget `seo.outreach` per day).
- Approved outreach is sent through `MailService.sendOutboundDraft` (ledger: one first contact per domain, one follow-up after 7 days — pack `contactLedgerRule`).
- Directory submissions execute in Chrome via the pack `directorySubmission` executor; login walls and captchas stop the instance (captchas are never solved).

## Browser flows

- Links snapshot: `authority/links-snapshot.ts` (`defaultLinksSnapshotFlow`).
- Directory submit: `authority/directory-submit.ts` (`defaultDirectoryFormFlow`).

Manual verification: `docs/verification/WI-3030.md`.