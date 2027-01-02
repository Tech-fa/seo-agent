# Mail, alerts, and contact ledger

Implements platform spec §3.11 (FR-MAIL-01–05).

## MailService

- Builds RFC 5322 plain-text messages and sends through the Google connection (`users.messages.send`).
- Settings live on the `platform_config` document: `alertEmail`, `mailSenderName`, `mailOptOutLine` (default opt-out per WI-3015 D2), `connectedGoogleEmail` (cached after first profile read, forgotten when Google is connected or disconnected).
- API: `GET/PATCH /api/mail/settings`, `POST /api/mail/test-alert`.

## Human alerts (FR-MAIL-01, FR-MAIL-02)

- When an instance enters `waiting` for login, second factor, captcha, reconnect, session instability, no access to the Search Console property (`no_property`), or `needsYou`, the platform sends **one** Gmail alert per wait episode (`waitEpisode` on the instance document). An alert that cannot be sent is logged.
- Subject: `[Agents] <instance> needs you: <reason>` (D1).
- Wait ends via `POST /api/instances/:id/resume` or the **5-minute** `WaitMonitorService` tick (for browser waits: `detectLoginWall` returns `none`).

## Weekly summary (FR-MAIL-05)

- Off by default. Settings on `platform_config`: `weeklySummaryEnabled`, `weeklySummaryDay` (0 is Sunday), `weeklySummaryTime` (local `HH:MM`). Edited under Settings, same API as the other mail settings.
- `WeeklySummaryService` checks every minute whether the last scheduled time has had its email, so a missed one goes out when the laptop is awake again. Several missed weeks give one email, which covers the whole time since the last one. Times before the schedule was saved are not made up for.
- One email per ISO week. The week is recorded in `platform_config/weekly_summary` just before the email goes to Gmail. An error before that, a 4xx answer (except 408) or a server that was never reached is tried again after 15 minutes. After any other error the email may have been sent, so that week is not tried again; the next email covers it.
- Content: stored facts only, never messages, reasons or summaries that an agent wrote. A verdict counts when the evaluator of a pack gave it (`changes.verdictAt`), and "reverted" counts the changes that were really undone in the period (`git.reverted` events).
- A pack adds its own part with `weeklySummaryProvider` (`title`, `lines(ctx)`). If it fails, the email says so and is still sent.

## `mail.send` tool (FR-MAIL-03)

- Platform tool `mail.send` with action type `mail.send` (default **approve**).
- Pending drafts live in `approvals`; approval executes ledger checks and send, storing the Gmail message id on the approval and a `contacts` ledger row.
- An approved email that the ledger checks refuse at sending becomes `failed` with the reason, and the pass goes on.
- The approval becomes `maybe_sent` and the contact is recorded just before the email goes to Gmail. A refusal (a 4xx answer, except 408) or a server that was never reached sets both back, so a later pass sends the email. After any other error, or a crash, both stay: the email is not sent again by itself and the owner decides (see `approvals-spec.md`). `wasNotSent` in `mail.errors.ts` is the one rule for this, also for the weekly summary.

## Contact ledger (FR-MAIL-04)

- Collection `contacts`: per-address sends (without `messageId` when it is unclear whether the email went out) plus `doNotContact` markers (address or domain).
- Packs may set `contactLedgerRule` (`firstContactPerDomain`, `followUps`, `followUpAfterDays`); platform default (D3): one first contact per domain, one follow-up after 7 days.
- Every outbound body must include the configured opt-out line and the sender's real name in settings.

## Tests

- `api/src/core/mail/alerts.spec.ts` — AC-1, AC-2
- `api/src/core/mail/weekly-summary.service.spec.ts`, `weekly-summary-content.spec.ts` — weekly summary
- `api/src/core/mail/mail-tool.spec.ts` — AC-3
- `api/src/core/mail/contacts.spec.ts` — AC-4
- Manual: `docs/verification/WI-3015.md` — AC-5