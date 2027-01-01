# Mail, alerts, and contact ledger

Implements platform spec §3.11 (FR-MAIL-01–04).

## MailService

- Builds RFC 5322 plain-text messages and sends through the Google connection (`users.messages.send`).
- Settings live on the `platform_config` document: `alertEmail`, `mailSenderName`, `mailOptOutLine` (default opt-out per WI-3015 D2), `connectedGoogleEmail` (cached after first profile read).
- API: `GET/PATCH /api/mail/settings`, `POST /api/mail/test-alert`.

## Human alerts (FR-MAIL-01, FR-MAIL-02)

- When an instance enters `waiting` for login, second factor, captcha, reconnect, session instability, or `needsYou`, the platform sends **one** Gmail alert per wait episode (`waitEpisode` on the instance document).
- Subject: `[Agents] <instance> needs you: <reason>` (D1).
- Wait ends via `POST /api/instances/:id/resume` or the **5-minute** `WaitMonitorService` tick (for browser waits: `detectLoginWall` returns `none`).

## `mail.send` tool (FR-MAIL-03)

- Platform tool `mail.send` with action type `mail.send` (default **approve**).
- Pending drafts live in `approvals`; approval executes ledger checks and send, storing the Gmail message id on the approval and a `contacts` ledger row.
- An approved email that the ledger checks refuse at sending becomes `failed` with the reason, and the pass goes on.

## Contact ledger (FR-MAIL-04)

- Collection `contacts`: per-address sends plus `doNotContact` markers (address or domain).
- Packs may set `contactLedgerRule` (`firstContactPerDomain`, `followUps`, `followUpAfterDays`); platform default (D3): one first contact per domain, one follow-up after 7 days.
- Every outbound body must include the configured opt-out line and the sender's real name in settings.

## Tests

- `api/src/core/mail/alerts.spec.ts` — AC-1, AC-2
- `api/src/core/mail/mail-tool.spec.ts` — AC-3
- `api/src/core/mail/contacts.spec.ts` — AC-4
- Manual: `docs/verification/WI-3015.md` — AC-5