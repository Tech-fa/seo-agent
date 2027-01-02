# Approvals (platform)

Implements platform spec §3.14 (FR-APR-01–04).

## Action types

Platform ids: `repo.change`, `mail.send`, `browser.submit`. Pack action types are namespaced (`<kind>.<id>`).

Each instance stores optional `settings.approvalModes` overrides (`auto` | `approve`), defaulting to the declaring pack or platform default (`approve` for platform risky actions).

## Flow

1. Tools call `approvals.request` (or platform tools that wrap it) when mode is `approve`.
2. The pass ends with outcome `needs_approval` and a pending document in `approvals`.
3. Console **Approvals** (`GET /api/approvals`, `POST .../approve`, `POST .../reject`) lists drafts across instances. Mail fields are editable before approve; repo diffs are read-only (reject with a note).
4. On the instance’s next pass, `executeApprovedForInstance` runs approved rows through the action executor before task choice. Rejections and execution failures appear in the pass prompt via the `platform.approvals` summary provider.
5. An email that may have been sent waits as `maybe_sent` in the same list, without an expiry. "Send again" makes it `approved` for the next pass; "Do not send again" makes it `executed`. The contact counts in both cases.
6. Pending drafts expire after 14 days; local `agent/draft-<approvalId>` branches are deleted on execute, reject, or expiry.

## Facts and questions

- A `repo.change` draft may hold `claims` (text, status, source) when the pack has a `claimReviewer`. The console lists them above the diff, unproven ones first. A change the reviewer checked (for SEO, one that adds a page) is queued even in `auto` mode.
- A draft with `questions` is shown as a form. Approving sends `draftPatch.answers` in the same order; the pack executor stores them.
- Pack tools queue their own action types with `ctx.services.requestApproval`, because their store cannot write platform collections.

## Executors

- `repo.change`: cherry-pick draft branch, re-run guard, build, push (`GitService.applyApprovedRepoDraft`).
- `mail.send`: send via `MailService.sendOutboundDraft` on execution (not on approve).
- Pack executors register on `AgentPack.actionExecutors` (test pack: `approval_action`).

## API

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/approvals` | Pending queue, and emails that may have been sent |
| POST | `/api/approvals/:id/approve` | Approve; optional `draftPatch` for mail fields or `answers` |
| POST | `/api/approvals/:id/reject` | Reject with `note` |
| POST | `/api/approvals/:id/maybe-sent` | Decide on a `maybe_sent` email: `sendAgain` true or false |