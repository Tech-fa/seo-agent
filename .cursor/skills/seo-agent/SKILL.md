---
name: seo-agent
description: What the Agent platform (seo-agent repo) is, how it is built, and the rules that must not be broken. Use before changing code, when planning work items, or when asked how to run or test the platform.
---

# Agent platform (seo-agent)

Living project memory. Update this file on every ticket branch with what changed.

## What the project is

A private app on your laptop that runs AI **agent packs** on local **workspaces** (folders, usually git repos). The platform (`api/src/core/`) provides workspaces, store, loop, sessions, tools, git guard, and the Vue console. Each **pack** (`api/src/agents/<kind>/`) adds one agent kind; the first pack is SEO (`docs/agents/seo/seo-spec.md`).

## Non-negotiable rules

- **Localhost only:** API and dev console bind `127.0.0.1` (API port `3100`, Vite `5173`).
- **App data outside the repo:** `$APP_HOME` (default `~/.agent-platform`) holds store, logs, secrets, Chrome profiles — never inside a workspace or this repo.
- **Pack boundary:** Packs import the platform only through `api/src/core/sdk`. ESLint enforces this (`eslint-rules/pack-boundary.mjs`); core never imports `api/src/agents/**`, and a pack never imports another pack. Tests (`*.spec.ts`, `*.int-spec.ts`) may import any code.
- **No secrets in repo, logs, prompts, or views.**

## Repository layout

```text
api/src/core/<module>/     # 15 platform modules
api/src/core/store/        # SQLite JSON store + EventsService (WI-3002)
api/src/core/sdk/          # pack contract (AgentPack, defineAgentPack, SDK_VERSION)
api/src/core/agents/       # registry, validation, namespacing, seed sync, GET /api/agents
api/src/agents/<kind>/     # one pack per folder (index.ts exports default pack)
api/src/load-agent-packs.ts  # runtime discovery (not under core — ESLint)
api/test/packs/test-pack/  # contract test pack (every contribution type)
api/scripts/backup.ts      # store.sqlite backup via `VACUUM INTO`
web/src/                   # Vue 3 console (no per-pack Vue)
docs/platform-spec.md
docs/work-items.json
```

Core modules (spec §7): `store`, `workspaces`, `agents`, `instances`, `tasks`, `loop`, `agent-session`, `tools`, `connections`, `browser`, `mail`, `git`, `approvals`, `changes`, `views`.

## Loop (WI-3012)

- **Scheduler:** `LoopService` ticks every 30 s, respects `platform_config` (`maxConcurrentPasses`, `passTimeoutMinutes`) and per-instance `loop.passIntervalMinutes` (default 30) from last pass end.
- **Pass:** write lock for full pass → discovery first pass (no choice) or eligibility → choice prompt (`task.choose`) → task tools + `run.report`. Runs in `runs` collection.
- **Eligibility:** `api/src/core/loop/eligibility.ts` (+ pack rules, budgets, changes lock hook, `requiresData`).
- **Prompt:** role + eligible tasks + summary providers (messages, approvals, changes, neighbours, pack providers) ≤ 12k chars (`prompt-builder.ts`).
- **Tools:** `task.choose` in `builtin-tools.ts`; `PassContextStore` in `api/src/core/tools/pass-context.store.ts`.
- **Recovery:** `recoverInterruptedPasses` on startup (FR-LOOP-09).
- **Spec:** `docs/loop-spec.md`.
- **Tests:** `scheduler.spec.ts`, `eligibility.spec.ts`, `prompt-builder.spec.ts`, `pass.spec.ts`, `api/test/loop-errors.int-spec.ts`.

## Agent session (WI-3006, WI-3008)

- One `agent acp` child per instance (`AGENT_BIN` / `resolveAgentBin()`, args `acp`); cwd = workspace `realPath`; child env drops `APP_HOME`.
- `AcpClient` speaks JSON-RPC NDJSON (`initialize`, `session/new` with `mcpServers`, `session/prompt`, `session/cancel`); handles `session/update` and `session/request_permission`.
- `session/new` includes MCP server `agent-platform` (`mcp-bridge.ts` stdio → `POST /api/tools/mcp/*` on 127.0.0.1; per-session token).
- `PermissionPolicy` allows in-workspace edits; denies git commit/push/reset/rebase/checkout/switch/branch delete/clean, rm of tracked paths, and paths outside the workspace. Decisions → `session.permission_decision` events.
- Restarts: backoff 10 s / 60 s / 300 s; fourth failure in an hour → instance `waiting` / `session_unstable`. Failed pass → `run.failed` / `session_exited`.
- Transcripts: `transcripts` collection via `TranscriptService` (per update, `instanceId`, `runId`, `recordedAt`).
- Tests: `api/test/fake-acp-agent.mjs` + `session-manager.spec.ts`, `permission-policy.spec.ts`, `transcript.spec.ts`.
- Spike: `api/scripts/acp-spike.ts`; notes `docs/acp-notes.md`; spec `docs/agent-session-spec.md`; manual `docs/verification/WI-3006.md`.
- **Conversation (WI-3008):** `GET /api/instances/:id/stream` (SSE + `Last-Event-ID`), `GET .../transcript`, `POST .../messages` (`cancelPass`, queue max 20). `InstanceStreamHub`, `messages.service.ts`, `stream.controller.ts`. Console `web/src/components/ConversationPanel.vue` (DOMPurify markdown, queue). Tests: `stream.controller.spec.ts`, `messages.service.spec.ts`, `ConversationPanel.spec.ts`.

## Instances (WI-3005)

- Collection `instances`: `workspaceId`, `kindId`, ajv-validated `settings`, `state`, `profile` (manual overrides + discovery suggestions), `budgetCounters` (local day / ISO week).
- API: `GET/POST /api/instances`, `GET/PATCH /api/instances/:id`, `PATCH .../profile`. Creates check enabled kind, git/origin, connections (`IConnectionsService.missingConnections`), and refuse duplicate kind per workspace.
- State machine: `api/src/core/instances/state-machine.ts` (idle ↔ running/waiting, paused, archived).
- Workspace pause/resume/archive delegates to `InstancesService` (`forwardRef` between workspaces and instances modules).
- Spec: `docs/instances-spec.md`.
- Tests: `instances.service.spec.ts` (AC-1, AC-2), `state.spec.ts` (AC-3), `profile.spec.ts` (AC-4).

## Change tracking (WI-3018)

- **Service:** `api/src/core/changes/` — store collection `changes`, pack evaluators (`api/src/core/sdk/evaluator.ts`), lifecycle job every 15 minutes (`changes-lifecycle.service.ts`, D1), target locks via `limits.targets` on tasks (D2).
- **Hook:** `ChangesService.onCommittedChange` from `GitService` after commit; default evaluator (unknown `changeKind`) is live at push and verdict `keep`.
- **Revert:** platform action type `change.revert` (default `auto`) → `GitService.revert` or approval with `ChangeRevertDraft`.
- **Tools:** read-only `changes.list`; prompt summary `platform.changes`.
- **Spec:** `docs/changes-spec.md`.
- **Tests:** `lifecycle.spec.ts` (AC-1, AC-3, AC-4), `locks.spec.ts` (AC-2).

## Git and guard (WI-3016)

- **GitService** (`api/src/core/git/`): preflight, propose, applyDraft, revert, `patchGuardSettings`. Git via `git-exec.ts` (child_process argument arrays only; no `--force`; `git-exec.spec.ts` asserts safety).
- **Guard:** platform rules in `guard/platform-rules.ts` plus pack `guardRules` (fail-closed); optional workspace extras; refusals restore the tree and record via `ChangesService` / `guard.refused` events.
- **Git settings and hooks:** `GitSettingsWatch` (`git-settings-watch.ts`) keeps a copy during each prompt and puts changes back. In `GitService` run git only through `this.git`, which checks first. It has its own `GitSettingsModule`, because importing `GitModule` in the agent session breaks the module load order.
- **Diff text:** make every diff for the guard with `PATCH_OPTIONS` (`diff-collect.ts`). A diff that fails, is over 10 MB or hides a page as binary sets `diffProblem`, and `platform.readable-diff` refuses it. Never fall back to an empty diff.
- **Tool:** `git.propose` in `api/src/core/tools/git-tools.ts` (pass context supplies workspace path, publish branch, build command, origin).
- **SDK:** `api/src/core/sdk/guard-rule.ts` (`GuardRule.inspect`).
- **Tests:** `preflight.spec.ts`, `guard.spec.ts`, `guard-rules.spec.ts`, `api/test/git.int-spec.ts`, `api/test/fixtures/git/repo-harness.ts`.
- Spec: `docs/git-spec.md`. Human review: `docs/verification/WI-3016.md`.

## Workspaces (WI-3003)

- Collection `workspaces` in the store: path, `realPath`, git facts (origin without credentials), settings (`name`, `publishBranch`, `buildCommand`), `state`, and optional `writeLock` on the document (stale heartbeat > 2 minutes).
- API: `GET/POST /api/workspaces`, `GET/PATCH /api/workspaces/:id`, `POST .../pause|resume|archive`. Error codes include `WORKSPACE_PATH_NOT_FOUND`, `WORKSPACE_PATH_ALREADY_ADDED`, `WORKSPACE_ARCHIVED`.
- `WriteLock` (`api/src/core/workspaces/write-lock.ts`): `acquire` / `release` / heartbeat; cleared on module start when stale.
- Console: `web/src/views/workspaces/` (add dialog, list on home), settings on `WorkspaceView`.

## Commands

| What | Command |
|---|---|
| Install | `npm install` |
| Dev (API + console) | `npm run dev` |
| Build | `npm run build` |
| Production API | `npm run start` |
| All tests | `npm test` |
| Lint | `npm run lint` |
| Store backup | `npm run backup-store -w api` (optional destination path) |
| macOS LaunchAgent | `npm run install-agent` / `npm run uninstall-agent` (after `npm run build`) |

Ticket runner uses `npm test` as `--test-cmd` unless a ticket says otherwise.

## Tech stack (D1)

- **API:** Node 22, NestJS 11, TypeScript strict, **better-sqlite3** (WAL JSON document store), Jest; ajv, `googleapis`, `@modelcontextprotocol/sdk`, zod.
- **Console:** Vue 3 script setup, TypeScript, Vite, Vue Router 4, Pinia, Vitest.
- **Agent runtime:** Cursor CLI `agent acp` (ACP sessions, WI-3006).

## Tools (WI-3007)

- **Registry:** `api/src/core/tools/tool-registry.ts` merges platform builtins and pack tools (namespaced).
- **Allowlists:** pass = task tools + `run.report`; chat = read-only only; idle refuses calls (`tool_not_allowed`).
- **Scope:** `scoped-store.ts` filters pack collections by `instanceId` (collection prefix `kind_with_underscores`, hyphens in kind id → `_`).
- **Bridge:** `mcp-bridge.ts` via `@modelcontextprotocol/sdk`; env `AGENT_PLATFORM_API_BASE`, `AGENT_PLATFORM_TOOL_TOKEN`.
- **Builtins:** `store.read`, `profile.read`, `profile.write` (optional pack `profileSchema`), `run.report`.
- **Redaction:** `redactor.ts` (sensitive keys and URL userinfo; summaries ≤ 2,000 chars).
- **Spec:** `docs/tools-spec.md`.
- **Tests:** `api/test/tools-bridge.spec.ts`, `tool-registry.spec.ts`, `tool-context.spec.ts`, `redactor.spec.ts`, `tools.controller.spec.ts`.

## Mail (WI-3015)

- **Send:** `MailService` builds RFC 5322 plain text and calls Gmail `users.messages.send` via `ConnectionsService` (`api/src/core/mail/mail.service.ts`, `rfc5322.ts`, `gmail-client.ts`).
- **Settings:** `platform_config` fields `alertEmail`, `mailSenderName`, `mailOptOutLine` (default per D2); API `GET/PATCH /api/mail/settings`, `POST /api/mail/test-alert`.
- **Human alerts:** one Gmail per wait episode (`waitEpisode` on instance); subject `[Agents] <instance> needs you: <reason>` (D1). `WaitAlertsService` hooks `InstancesService.transitionState`; `WaitMonitorService` checks every 5 minutes for cleared login walls.
- **Resume:** `POST /api/instances/:id/resume`; console **Resume** on `InstanceView.vue` when waiting.
- **Weekly summary:** optional, off by default. `WeeklySummaryService` (sending), `weekly-summary-schedule.ts` (when, once a week), `weekly-summary-content.ts` (text from stored data); packs add a part with `weeklySummaryProvider`.
- **Tool:** platform `mail.send` → action type `mail.send` (default approve) → `approvals` collection → ledger check → send.
- **Ledger:** `contacts` collection; pack `contactLedgerRule` (default D3: one first contact per domain, one follow-up after 7 days). Refuses do-not-contact, missing opt-out line, and missing sender name.
- **Specs:** `docs/mail-spec.md`; manual `docs/verification/WI-3015.md`.
- **Tests:** `alerts.spec.ts` (AC-1, AC-2), `mail-tool.spec.ts` (AC-3), `contacts.spec.ts` (AC-4).

## Approvals (WI-3017)

- **Service:** `api/src/core/approvals/` — modes per action type (`settings.approvalModes`), `approvals.request`, approve/reject API, 14-day expiry, draft branch cleanup.
- **Platform action types:** `repo.change`, `mail.send`, `browser.submit` in `platform-action-types.ts`; executors in `approval-executor.ts` (mail sends on pass execution, not on approve).
- **Tools:** `git.propose` and `mail.send` queue when mode is `approve`; builtin `approvals.request` for pack drafts; pass ends `needs_approval` via `PassContextStore.markNeedsApproval`.
- **Loop:** `executeApprovedForInstance` runs at pass start (`pass-runner.ts`); rejections in prompt via `platform.approvals` summary provider (`approval-summary.ts`).
- **SDK:** `PackActionExecutor` + `actionExecutors` on `AgentPack`; test pack `approval_action`.
- **Console:** `web/src/views/approvals/ApprovalsView.vue` — global queue (`GET/POST /api/approvals`).
- **Spec:** `docs/approvals-spec.md`.
- **Tests:** `api/test/approvals.int-spec.ts`, `executor.spec.ts`, `approvals.summary.spec.ts`, `ApprovalsView.spec.ts`.

## Mail (WI-3015)

- **Send:** `MailService` builds RFC 5322 plain text and calls Gmail `users.messages.send` via `ConnectionsService` (`api/src/core/mail/`).
- **Settings:** `platform_config` — `alertEmail`, `mailSenderName`, `mailOptOutLine` (D2 default); `GET/PATCH /api/mail/settings`, `POST /api/mail/test-alert`.
- **Human alerts:** one Gmail per `waitEpisode` on the instance; subject `[Agents] <instance> needs you: <reason>` (D1). `WaitMonitorService` re-checks browser waits every 5 minutes.
- **Resume:** `POST /api/instances/:id/resume`; **Resume** button on `InstanceView.vue`.
- **Tool:** `mail.send` → `mail.send` action type (default approve) → `contacts` ledger → Gmail message id on approval.
- **Specs:** `docs/mail-spec.md`; manual `docs/verification/WI-3015.md`.
- **Tests:** `alerts.spec.ts`, `mail-tool.spec.ts`, `contacts.spec.ts`.

## Browser (WI-3014)

- **Chrome:** `puppeteer-real-browser` `connect`, visible (`headless: false`), profile `$APP_HOME/chrome/<workspaceId>`; lazy start; idle close after 10 minutes (`puppeteer-driver.ts`).
- **Tools:** `browser.open`, `read`, `screenshot`, `click`, `type`, `waitFor`, `download` registered in `ToolsService` via `browser-tools.ts`. Screenshots/downloads under `$APP_HOME/runs/<runId>/`.
- **Login walls:** `login-wall.ts` after navigation; returns `login_required` / `captcha` and sets instance `waiting` (`login` / `captcha`). Never types passwords or OTP fields (`sensitive-fields.ts`).
- **Pack blocks:** `manifest.blockedUrlPatterns` (glob); enforced in `browser.open` per kind (`url-patterns.ts`). Test pack blocks `https://blocked.example/*`.
- **Spec:** `docs/browser-spec.md`; manual `docs/verification/WI-3014.md`.
- **Tests:** `login-wall.spec.ts` (AC-2), `browser.tools.spec.ts` (AC-3/4), `api/test/browser.int-spec.ts` (AC-1; skipped unless `RUN_BROWSER_INT_TESTS=1`; always skipped when `CI` is set).

## Connections (WI-3013)

- **Google OAuth:** loopback redirect on `127.0.0.1` via `GoogleConnectionProvider`; tokens and client credentials in `$APP_HOME/secrets.json` (mode `600`; `main.ts` refuses looser permissions).
- **Scopes:** union of `PLATFORM_GOOGLE_SCOPES` (`gmail.send`) and enabled packs' `requires.connections`; growth → `reconnect_needed` and affected instances `waiting` / `reconnect`.
- **Service:** `ConnectionsService` — `getClient`, `request` (408/429/5xx backoff 1s→16s + jitter, none when the daily limit is used up; `onlyRetryRefused` for email, `maxRetries`; optional daily quota), `listConnections`, connect/reconnect/disconnect.
- **API:** `GET/POST /api/connections`, `POST .../:provider/connect|reconnect|disconnect`.
- **Console:** `web/src/views/settings/Connections.vue` on Settings.
- **Spec:** `docs/connections-spec.md`; manual `docs/verification/WI-3013.md`.
- **Tests:** `scopes.spec.ts`, `google-provider.spec.ts`, `request-wrapper.spec.ts`, `secrets.spec.ts`, `api/test/google-retry.int-spec.ts`, `Connections.spec.ts`.

## Tasks (WI-3011)

- Collection `tasks`: catalog documents (`id` = `{kind}.{slug}`, limits, `allowedTools`, `enabled`, `version`, `seedVersion`, `editedByYou`, `unavailable` when tools missing).
- Collection `task_versions`: prior snapshots on each user edit (`{taskId}@v{n}`).
- Seeding: `upsertSeedTasks` in `api/src/core/agents/seed-sync.ts` (unchanged rule from WI-3004).
- API: `GET/POST/PATCH /api/tasks`, `GET /api/tasks/kinds/:kindId/tools`, duplicate/enable/disable on `POST .../duplicate|enable|disable`.
- `TasksService` validates name and instructions (max 8,000 chars); duplicates use `-copy-n` id suffix (D1).
- Console: `web/src/views/tasks/` global list with kind/group filters, editor with per-kind tool picker; disabled kinds greyed (D2).
- Spec: `docs/tasks-spec.md`.
- Tests: `tasks.seed.spec.ts`, `tasks.service.spec.ts`, `TasksView.spec.ts`.

## Console home and instance (WI-3020)

- **SDK:** `headlineProvider` on `AgentPack` (`HeadlineProvider` in `api/src/core/sdk`) returns `{ label, value, trend }` for the home card.
- **API:** `GET /api/overview`, `GET /api/overview/stream` (SSE `instance_updated`), `GET /api/instances/:id/runs`, `.../runs/:runId`, `.../changes`. Passes persist `choicePrompt` / `taskPrompt` on run documents.
- **Overview:** `api/src/core/instances/overview.service.ts` aggregates state, loop meta, approvals, open changes, and pack headline.
- **Console:** `web/src/views/home/HomeView.vue` (workspace instance cards, no polling), `web/src/views/instances/InstanceView.vue` (tabs: conversation, runs, changes, profile, settings, views).
- **Spec:** `docs/console-home-spec.md`; manual `docs/verification/WI-3020.md`.
- **Tests:** `overview.spec.ts`, `HomeView.spec.ts`, `InstanceView.spec.ts`, `App.spec.ts`.

## Views (WI-3019)

- Collection `views` (seeded by packs via `upsertSeedViews`); instance views set `instanceId` when agents call `views.write`.
- **Schema and validation:** `api/src/core/views/view.schema.ts` (ajv; collection allowlist via platform collections + pack `viewableCollections`).
- **Query executor:** `query-executor.ts` — declarative `filter`, `groupBy`, metrics (`sum`/`avg`/`weightedAvg`/`count`), `dateRange`, `sort`, `limit` (max 5,000 rows, D2); scoped per instance.
- **API:** `GET /api/instances/:id/views`, `POST .../views/query`; builtin tool `views.write`.
- **Live updates:** `InstanceStreamService.publishViewUpdated` → SSE `view.updated` on `/api/instances/:id/stream`.
- **Console:** `ViewsPanel.vue` + `web/src/components/widgets/` (Chart.js line/bar, DOMPurify markdown with no remote images, D1).
- Spec: `docs/views-spec.md`.
- Tests: `views.schema.spec.ts`, `views.query.spec.ts`, `MarkdownWidget.spec.ts`, `ViewsPanel.spec.ts`.

## Agent packs and registry (WI-3004)

- **SDK:** `api/src/core/sdk/` — `defineAgentPack`, `SDK_VERSION` (1), `AgentPack` types, re-exported platform service interfaces.
- **Registry:** discovers `api/src/agents/*/index.js` at startup via `load-agent-packs.ts`, validates with ajv, namespaces tools (`kind.name`), collections (`kind_with_hyphens_as_underscores` + `_` + local name), records disabled packs without stopping others.
- **State:** `agent_kinds` collection documents enabled flag, version, problems; seed tasks/views upserted into `tasks` / `views` by `seedVersion` (skips rows with `editedByYou`).
- **API:** `GET /api/agents` → `{ kinds: [...] }`; `PATCH /api/agents/:kindId` with `{ enabled }` persists to `agent_kinds`.
- **Console (WI-3009):** `web/src/views/agents/` agents screen; `SchemaForm.vue` for pack settings; workspace **Add agent** dialog (`AddAgentDialog.vue`). Spec: `docs/agents-console-spec.md`.
- **Docs:** `docs/agents/README.md`; manual checklist `docs/verification/WI-3004.md`.

## Data-defined agents (WI-3010)

- **Kinds:** Documents in `agent_kinds` with `source: 'data'` (no `api/src/agents/<kind>` folder). Loaded at startup beside code packs; validated in `data-defined.validator.ts`; synthetic pack in `data-defined.pack.ts` (default evaluator: live on push, verdict keep; no custom guard weakeners).
- **Tools:** Data-defined tasks may use platform builtins plus pack tools marked `shareable` (`api/src/core/sdk/pack-types.ts`). Catalog: `GET /api/agents/shareable-tools`.
- **API:** `POST /api/agents` (create), `PATCH /api/agents/:kindId` (edit or enable/disable), `POST /api/agents/import`, `GET /api/agents/:kindId/export`. After writes, tool registry reloads via `ModuleRef` in `agents.controller.ts`. The platform modules import each other (agents↔tools↔instances), so inject across them with `forwardRef`; `api/test/module-load-order.spec.ts` checks it.
- **Git:** `git.propose` platform tool (`createGitTools` → full `GitService` guard/build/commit/push flow).
- **Console:** `web/src/views/agents/` — list, **New agent**, editor with shareable tool picker (`AgentEditor.vue`).
- **Example:** `docs/agents/examples/docs-keeper.json`; spec `docs/agents/data-defined-spec.md`.
- **Tests:** `data-defined.spec.ts`, `export-import.spec.ts`, `data-defined-agent.int-spec.ts`, `AgentEditor.spec.ts`.
- **Manual:** `docs/verification/WI-3010.md`.

## Store (WI-3002)

- Database: `$APP_HOME/store.sqlite`, WAL + `synchronous NORMAL`.
- Each **collection** (name `/^[a-z][a-z0-9_]{1,62}$/`) is a table (`id`, `workspace_id`, `instance_id`, `created_at`, `updated_at`, `body` JSON), created on first use.
- **StoreService:** `get`, `put`, `patch` (deep merge), `find` (JSON path filters, sort, limit), `delete`, `count`, `transaction`, `ensureIndex`.
- **EventsService:** `record(scope, type, data)` and `list(filters)` in `platform_events` (same DB file).
- Missing document ids get a **ULID**. Every write runs in a transaction.
- **Statements:** `SqliteStore` prepares through `StatementCache` (`statement-cache.ts`), which reuses a statement by its SQL and keeps 200. Put values in parameters, never in the SQL text.
- Pack-facing types: `api/src/core/sdk/index.ts` (`IStoreService`, `IEventsService`, document/query types).

## Decisions

- **D1:** Node 22, NestJS 11, TS strict, Jest; Vue 3, Vite, Router 4, Pinia, Vitest.
- **D2:** `$APP_HOME` default `~/.agent-platform` for store, logs, secrets, profiles.
- **D3:** API never binds `0.0.0.0`; port `3100`; console dev `5173`.
- **D4:** Core in `api/src/core`, packs in `api/src/agents/<kind>`; packs use only `api/src/core/sdk`.
- **D5 (store):** SQLite via better-sqlite3, JSON bodies, no ORM; secrets never in the store DB.

## Gotchas

- Dev: Vite proxies `/api` to the API; production serves `web/dist` from Nest when built.
- `LoggingService` writes daily rotating files under `$APP_HOME/logs` (14 days); console shows recent errors via `GET /api/logs/errors`.
- `StoreService` and `EventsService` each open their own SQLite connection to `store.sqlite` (fine under WAL).
- **Sleep:** loop tick gap &gt; 2 minutes fails active passes as `interrupted`, rechecks ACP sessions (`api/src/core/loop/sleep-wake.ts`).
- **LaunchAgent label:** `platform_config.launchAgentLabel` (default `local.agent-platform`); install script `api/scripts/launchd.ts`.
- **Backups:** scheduler copies store daily to `$APP_HOME/backups/`, keeps 14 (`api/src/core/store/store-backup.ts`).
- `AddAgentDialog` uses `watch(..., { immediate: true })` on `open` so a dialog mounted already open still picks a kind and shows unavailable reasons (AC-3).

## Operations (WI-3021, NFR-REL-03)

- Spec: `docs/operations-spec.md`; manual reboot checklist `docs/verification/WI-3021.md`.
- `LoopService` runs `StoreBackupScheduler.runIfDue` each tick (`backup-scheduler.ts`); seeds ops fields via `writePlatformOperationsConfig` on start.
- `AgentSessionService.recheckSessionsAfterWake()` closes and reschedules sessions after sleep.

## SEO pack (WI-3022)

- **Path:** `api/src/agents/seo/` — kind id `seo`; manifest (git, Google webmasters + analytics.readonly, browser/mail/git), blocked Google SERP URLs, settings/profile JSON schemas, four budgets, five action types, mandatory guard rules, section 3 seed tasks + `discover_site`, rediscovery eligibility (>20 files), headline clicks metric, five summary providers.

## Search Console (WI-3023)

- **Path:** `api/src/agents/seo/search-console/` — property match (`property-match.ts`), daily pull job (`sync.ts` + pack job `search-console-pull` at `0 6 * * *` local), `seo_rankings` / `seo_pull_state` / `seo_index_state` collections, tools `rankings_query`, `sitemaps_list`, `sitemaps_submit`, `index_inspect` (1,800 inspections/day), rankings summary provider (top pages, movers, `dataThrough` freshness).
- **Platform:** `PackJobsService` runs pack `jobs` on startup (stale pull) and cron (`api/src/core/agents/pack-jobs.service.ts`); `PackToolContext` / `PackJobContext` pass optional `connections` and `instances` from the tool runner.
- **Settings:** `searchConsoleProperty`, `searchConsoleForceRefresh` (bypass once-per-day limit).
- **Fixtures:** `api/src/agents/seo/search-console/fixtures/search-analytics.ts` for unit tests (no live Google).
- **Tests:** `property-match.spec.ts`, `pull.spec.ts`, `tools.spec.ts`.

## Search Console totals (SE-136)

- **Code:** `api/src/agents/seo/search-console/totals.ts` — `seo_page_totals` (page × date) and `seo_site_totals` (date), pulled and stored in one transaction with `seo_rankings`. Spec: `docs/agents/seo/search-totals-spec.md`.
- **Rule:** never add up `seo_rankings` for the clicks of a page or the site: Google leaves rare queries out. Use `totalsSource` once for a comparison, then `findPageRows` / `findSiteRows` with that source for both periods.
- **Rule:** no `limit` on rows that are added up. `find` returns the oldest rows first, so a limit drops the newest days without a warning.
- **Tests:** `api/test/search-totals.int-spec.ts`, `api/test/large-site.int-spec.ts` (more rows than the old limits).

## Search Console breakdowns and reports (SE-135)

- **Code:** `api/src/agents/seo/search-console/` — `breakdowns.ts` (pull and store `seo_search_breakdowns`, one document per day and kind, state per kind in `seo_pull_state`), `search-reports.ts` (pure calculations and all thresholds), `brand.ts`, `canonical-choice.ts`, `report-tools.ts` (`seo.search_*`, all read-only). Spec: `docs/agents/seo/search-reports-spec.md`.
- **Gotcha:** the agent sees the first 2,000 characters of an answer, so lists are cut to fit and give `nextOffset`.
- **Gotcha:** Google does not allow `searchAppearance` together with another dimension; the pages of a type need a request filtered by that type.
- **Gotcha:** `evaluator/window.ts` cannot read `lastCrawlTime` from stored inspections (they hold the whole HTTP answer). Do not fix only that: `seo_index_state` keeps the latest crawl, not the first one after a change, so the observation window would move on with each crawl.
- **Tests:** `brand.spec.ts`, `search-reports.spec.ts`, `api/test/search-reports.int-spec.ts`.

## SEO ranking evaluator (WI-3027)

- **Code:** `api/src/agents/seo/evaluator/` — `page` and `newPage` pack evaluators (`seoPageRankEvaluator`, `seoNewPageRankEvaluator`): 28-day baseline (queries with ≥10 impressions, weighted position), live check every 15 minutes for 48 hours (`seo_change_live` expectations + fetch / `seo_pages` Chrome render), observation window from first post-live URL Inspection crawl or +7 days for 21 days (the first crawl is kept in `window.firstCrawlAt` on the change, because `seo_index_state` holds the latest one only), verdict vs site control (excluding pages touched by any change in baseline or window), thresholds from `settings.measurementThresholds`.
- **Evidence:** per-query before/after and `dailySeries` on the change; platform `beforeAfter` view when lifecycle completes.
- **Views:** seed `overview` — four line widgets (clicks, impressions, weighted position, key events from `seo_analytics`) with change markers from `changes.recordedAt`; pack `viewableCollections` local names (`rankings`, `analytics`, …) map to store collections `seo_rankings`, `seo_analytics`, etc.
- **Tests:** `baseline.spec.ts`, `window.spec.ts`, `verdict.spec.ts`, `evidence.spec.ts`.

## Page experience and GA4 (WI-3025)

- **Experience:** `api/src/agents/seo/experience/` — PSI v5 mobile/desktop (`seo.psi_run`), CrUX + lab in `seo_psi`, CWV and mobile findings in `seo_findings`, PSI key via `IConnectionsService.getPageSpeedInsightsApiKey()` (`secrets.json` → `pageSpeedInsightsApiKey`). Mobile layout at 390×844 uses `browser.setViewport` + `browser.evaluatePage`.
- **Analytics:** `api/src/agents/seo/analytics/` — GA4 property match from Admin `accountSummaries`, daily `runReport` into `seo_analytics`, job `ga4-analytics-pull`, tool `seo.analytics_query`, seed view `landing-conversions`.
- **Specs:** `docs/agents/seo/experience-spec.md`, `docs/agents/seo/analytics-spec.md`.
- **Tests:** `experience/psi.spec.ts`, `analytics/ga4.spec.ts`, `api/test/mobile-check.int-spec.ts` (Chrome; `RUN_BROWSER_INT_TESTS=1` on laptop).

## Lead tracking (SE-132)

- **Code:** `api/src/agents/seo/lead-tracking/` — `leadActions` on crawled pages, daily GA4 event report (`analytics/key-event-check.ts`), one `lead-tracking-missing` recommendation per site, `seo_lead_tracking` record, tool `seo.lead_tracking_report`.
- **Not measured:** never show a zero key-event count raw; use `shownKeyEvents` in tools and `unmeasuredFields` on viewable collections for views.
- **Guard:** `tracking-code-add` refuses adding tracking code to an existing file.
- **Gotcha:** this finding is not in `CRAWL_FINDING_CATEGORIES`, so a crawl neither resolves nor deletes it.
- **Spec:** `docs/agents/seo/lead-tracking-spec.md`.

## Index coverage (WI-3026)

- **Code:** `api/src/agents/seo/index-coverage/` — coverage report (`buildCoverageReport`, categories per FR-SEO-IDX-01), inspection rotation (oldest first within 1,800/day: sitemap URLs, and indexed or soft 404 pages outside the sitemap), tools `seo.index_report`, `seo.index_decide`, `seo.index_request`, sitemap staleness + daily submit job, indexing follow-ups (7-day re-inspect job), Chrome Search Console request-indexing flow (`browser-flow.ts`).
- **Store:** `seo_index_coverage`, `seo_index_decisions`, `seo_index_followups`, `seo_sitemap_tracking` (+ existing `seo_index_state`).
- **Budget:** `seo.indexRequest` 10/day (D2); pack jobs `index-followups` (`30 7 * * *`), `changed-page-inspections` (`45 7 * * *`), `sitemap-stale-submit` (`0 8 * * *`).
- **Summary:** `index_state` provider via `summarizeIndexCoverage` (counts from latest report + pending follow-ups).
- **Spec:** `docs/agents/seo/index-coverage-spec.md`; manual `docs/verification/WI-3026.md`.
- **Tests:** `index-report.spec.ts`, `coverage-report.spec.ts`, `decide.spec.ts`, `sitemap-staleness.spec.ts`, `request-indexing.spec.ts`, `request-task.spec.ts` (the seed task through `ToolsService`).

## SEO new pages (WI-3029)

- **Code:** `api/src/agents/seo/newpage/` — gap clustering from `seo_rankings` (90-day, ≥100 impressions), `intentCheck`, quality gate guard (`newpage-quality-gate`), weekly slot eligibility, tools `seo.newpage_gaps` and `seo.newpage_intent_check`.
- **Proof (SE-131):** `seo.newpage_proof` (committed site content + owner answers), `seo.newpage_ask_owner` (approval `seo.newPageQuestion`), guard `newpage-missing-proof`, eligibility `newpage-open-question`, and `claimReviewer` that puts claim sources on the approval.
- **Similarity:** 5-word shingled Jaccard ≤80% vs existing profile pages (D1).
- **Live:** reuses WI-3027 `checkChangeLive` for `newPage` (200, indexable, `seo_sitemap_urls`).
- **Spec:** `docs/agents/seo/newpage-spec.md`; manual `docs/verification/WI-3029.md`.
- **Tests:** `newpage.spec.ts`, `quality-gate.spec.ts`, `newpage-flow.spec.ts`, `newpage-live.spec.ts`, `proof.spec.ts`, `claims.spec.ts`, `proof-flow.spec.ts`.

## SEO on-page evidence (WI-3028)

- **Code:** `api/src/agents/seo/onpage/` — 28-day rankings + GA4 aggregates, CTR gap vs position-band medians, link candidates, cannibalization pairs, crawl-backed `review`.
- **Tools:** `seo.onpage_important_urls`, `review`, `ctrGap`, `linkCandidates`, `cannibalization` (read-only, shareable).
- **Guard:** `onpage-missing-evidence` refuses `git.propose` kind `page` without a matching `seo.onpage.*` tool call on the run (`ProposeInput.runId` → `guardSupplement.runToolCalls`).
- **Spec:** `docs/agents/seo/onpage-spec.md`; manual `docs/verification/WI-3028.md`.
- **Tests:** `onpage-evidence.spec.ts` (AC-1, AC-2), `evidence-gate.spec.ts` (AC-3).

## SEO authority and outreach (WI-3030)

- **Code:** `api/src/agents/seo/authority/` — Search Console links snapshot/diff (`seo_links`), directory qualification (`seo_directories`), unlinked mentions (`seo_mentions`), tools `seo.links.*`, `seo.directory.*`, `seo.mentions_find`, `seo.outreach_draft`, `seo.directory_submit_draft`, pack executor for `directorySubmission` (Chrome form plan; stops on login/captcha).
- **Outreach:** `seo.outreach` approvals execute through platform mail + shared `contacts` ledger (pack rule: one first contact per domain, one follow-up after 7 days).
- **Spec:** `docs/agents/seo/authority-spec.md`; manual `docs/verification/WI-3030.md`.
- **Tests:** `authority/links-diff.spec.ts`, `qualify.spec.ts`, `outreach-flow.spec.ts`.
- **Platform:** `PackActionExecutorContext.services` (mail/browser/instances) and `seo.outreach` approval execution route through `MailService`.

## Local business check (SE-133)

- **Code:** `api/src/agents/seo/local-business/` — type lists (`schema-types.ts`), matching of phones, addresses and names (`normalize.ts`), what a page shows (`page-details.ts`), the site's own business (`businesses.ts`), the four findings (`checks.ts`, called from `computeFindings`).
- **Guard:** `business-details-source` refuses contact details that are not on the site, in the crawl or in an owner message. `GitService` passes `siteContactDetails` and `ownerMessages`.
- **Gotcha:** read `@type` with `typesOf`, never directly: it can be a list or a full URL.
- **Spec:** `docs/agents/seo/local-business-spec.md`.

## SEO technical crawl (WI-3024)

- **Code:** `api/src/agents/seo/crawl/` — cheerio HTML parse, `schema-rules.ts` (JSON-LD), robots + sitemap discovery, polite fetch (4 concurrent, 5 rps, `AgentPlatform-SEO-Crawler/1.0`), optional Chrome render when HTML has no title (`PackToolContext.services.browser`).
- **Store:** `seo_crawls`, `seo_pages`, `seo_findings` (fingerprints, diff new/resolved, `recommendation` for guard-forbidden categories).
- **Rule:** a new category that the crawl raises goes in `CRAWL_FINDING_CATEGORIES` (`crawl/types.ts`). A crawl loads, settles and replaces only those; every other check settles its own findings.
- **Wrong domain:** `addresses.ts` reads Open Graph, Twitter and JSON-LD addresses, `wrong-domain.ts` groups them by host and checks the `www` redirect, `resolve-host.ts` asks DNS. Tests pass `deps.resolveHost`; without it no host is reported as missing. The owner accepts hosts with the setting `acceptedHosts`.
- **Tools:** `seo.crawl_run`, `seo.crawl_diff`, `seo.findings_list`; seed view `technical-findings` (table of open findings).
- **SDK:** `PackToolContext` includes `profile` and optional `services.browser` (wired from `ToolsService`).
- **Spec:** `docs/agents/seo/crawl-spec.md`; fixture site `api/test/fixtures/crawl/fixture-server.ts`; tests `api/test/crawl.int-spec.ts`, `api/src/agents/seo/crawl/findings.spec.ts`.
- **Gotcha:** Integration tests pass `politeness: { requestsPerSecond: 500 }` — production uses spec defaults only.
- **Guard:** `api/src/agents/seo/guard/` — diff inspectors for robots, noindex, canonicals, redirects (HTML, Vite/Vue, Next/Nuxt/Astro, Netlify `_redirects`, `vercel.json`, nginx), sitemap removals, outside-source paths, and URL changes of a page with impressions in the last 90 days (page totals, or query rows when there are none; compared by path on the site's host, with or without `www`). Git passes `instanceProfile`, and `searchData` (store and instance id) in `guardSupplement`, via extended `PackGuardContext`.
- **Fixtures:** `api/test/fixtures/sites/static` and `spa` (small git repos for manual discovery in `docs/verification/WI-3022.md`).
- **Tests:** `api/src/agents/seo/*.spec.ts` (pack, guard, safety, discovery, headline).

## Declining pages (SE-139)

- **Code:** `api/src/agents/seo/declines/` (`find-declines.ts` decides, `tools.ts` has `seo.rankings_declines`). Seed task `review_declining_page` reviews one page and does not edit.
- **Rule:** the tool is no evidence for an edit. The guard still needs a `seo.onpage_*` call for the page.
- **Spec:** `docs/agents/seo/declines-spec.md`. **Tests:** `declines/find-declines.spec.ts`, `api/test/rankings-declines.int-spec.ts`.

## AI assistants (SE-138)

- **Code:** `crawl/ai-crawlers.ts` (list of AI crawlers with the page each name comes from, access per crawl into `seo_ai_crawlers`), `analytics/ai-assistants.ts` (which GA4 source is which assistant), `analytics/ai-visits.ts` (`seo_ai_visit_days`, and `seo_ai_visit_sources` and `seo_ai_visit_pages` for the view), `ai-visibility-view.ts` (seed view `ai-visibility`), all under `api/src/agents/seo/`.
- **Rule:** add a crawler only from its provider's own documentation, and keep search and answers apart from model training.
- **Tables:** `options.columns` of a table widget chooses its columns.
- **Spec:** `docs/agents/seo/ai-visibility-spec.md`. **Tests:** `api/test/ai-visibility.int-spec.ts`, `crawl/robots.spec.ts`.

## Changelog

- SE-189: An error in the loop tick, while waking up, or when a pass starts is logged (`LoopService.logProblem`) and no longer ends the app. An agent whose start failed is tried again at the next tick.
- SE-188: The guard notices a change of git settings or hooks during the work of an agent before any git command runs, named or not and in any case, refuses it and puts the earlier files back.
- SE-187: The task `request_confirm_indexing` may use `seo.index_request`. An agent gets only the tools its task lists, so `pack.spec.ts` fails when a tool of the SEO pack that is not `readOnly` is on no seed task.
- SE-184: `seo.index_report` also re-inspects pages that are in the report only because of their last inspection (indexed but not in the sitemap, soft 404), so a deleted page leaves it. It reads only the inspections of the current property, because Google refuses pages outside it.
- SE-186: An agent kind created in the app stays registered when it is off, like a pack, so it can be turned on again. Check `enabled`, not only `getRegistered`. The registry's `disabled` list holds refused packs only.
- SE-185: The daily job `changed-page-inspections` inspects the page of each observed change until its first crawl is known. Jobs that inspect pages go through `runInspectionJob` (`index-coverage/jobs.ts`), which keeps the quota, stores the answer and reports a lost property.
- SE-182: An approved email is set to `maybe_sent`, and its contact recorded, just before it goes to Gmail. Only a clear refusal (`wasNotSent` in `mail.errors.ts`) sets it back to `approved`; otherwise the owner decides on the approvals screen (`POST /api/approvals/:id/maybe-sent`).
- SE-175: The headline and the rankings summary compare 28 full days with 28 full days, up to the last day with figures (`lastDayWithFigures` in `search-console/periods.ts`), so an unchanged site shows no fall.
- SE-183: A change is measured also when its page address is typed in another form. Read the pages of a change with `pageUrlFromChange` or `pageUrlsFromTargets` (`evaluator/baseline.ts`), not from `targets`. `storeInspection` stores the full form. A baseline stored under the typed form is worked out again at the verdict.
- SE-180: The verdict of a `page` change does not read position 0 of a period without impressions as a place: a page without impressions before is not judged by position or clicks, and without figures of other pages in both periods the verdict is `inconclusive`.
- SE-181: The store reuses prepared statements, so storing many rows in one loop no longer takes gigabytes of memory.
- SE-179: The daily Search Console pull and the indexing follow-ups go on when one agent fails. Use `runForEachAgent` (`search-console/agent-jobs.ts`), which stores the error for its agent. A refused property sets `no_property`, which now also sends an email. `redactString` is in the SDK and also hides tokens.
- SE-177: The guard refuses a change when the diff cannot be read, is over 10 MB or hides a page as binary (`-diff`, UTF-16), and makes the diff with fixed options whatever the git settings are.
- SE-178: Ids in `seo_index_decisions` and `seo_index_followups` include the agent. Read and store the row an agent keeps for a URL with `getUrlRow` and `putUrlRow` (`api/src/agents/seo/url-rows.ts`), which also handle ids from before the update.
- SE-176: The guard for changed page URLs compares the whole addresses of Search Console by host and path, and uses page totals, so it also protects pages whose queries Google does not name.
- SE-167: A `newPage` change may add one page file that the profile does not list, next to a known page and of the same type. Pack guard rules get `changeKind`, also when an approved draft is applied (`guardSupplement.proposeChangeKind` is only set during a pass).
- SE-170: The crawl follows a home page to the other `www` form (host, `robots.txt`, sitemap), and stops with a high `wrong-domain` finding when it leads to another domain. Earlier findings then stay open.
- SE-169: The guard for changed page URLs reads the last 90 days of the page instead of the oldest 50,000 rows, and a test with more than 100,000 old rows covers the on-page, new-page and experience reads.
- SE-168: `npm run lint` applies the pack boundary. The rule compares full paths, so it works from every folder and knows `core/agents` from a pack.
- SE-153: Ids in `seo_rankings` and `seo_index_state` include the agent, and ranking rows name their property. Another property starts with a first run again. Read both collections with `instanceId`, because two agents on one property each keep their rows. Store inspections with `storeInspection`.
- SE-136: Search Console totals by page and property, used by the headline, overview, weekly email, `rankings_query`, summary, important pages and verdicts; no 5,000-row limit on sums; share of clicks without a visible query.
- SE-133: Local business check (schema.org subtypes, type lists, recommended details, differences between pages, Google Business Profile link, reviews of itself) and a guard against invented contact details.
- SE-132: Lead tracking check (lead actions against GA4 key events), "not measured" instead of zero in tools, views and charts, and a guard against adding tracking code.
- SE-144: A crawl settles only the findings a crawl raises, and an index decision settles its own.
- SE-152: Short failures at Google (408, 429, 5xx) are retried, a used-up daily limit is not, and an email is only repeated after a 429.
- SE-131: Real proof required before a new page, owner questions with answers in the approvals queue, claim sources on repo approvals, and SDK `claimReviewer`, `services.readCommittedFile` and `services.requestApproval`.
- SE-139: `seo.rankings_declines` finds pages that lose search traffic beyond the rest of the site, and the task `review_declining_page` reviews one.
- SE-138: AI crawler access from `robots.txt` and visits from AI assistants, both in the `ai-visibility` view; `robots.txt` groups and wildcards follow Google's documentation.
- SE-135: Search Console by device, country, search appearance and image search, brand words, `seo.search_*` report tools and the `review_search_data` task. Stored URL inspections (the whole HTTP answer) are now read correctly by the index report.
- SE-134: Crawl findings `wrong-domain` and `www-redirect`, setting `acceptedHosts`, worst findings first in `seo.findings_list`, and a crawl that survives a sitemap on a dead host.
- WI-3030: SEO authority module (links snapshot/diff, directory qualify, mentions, outreach and directory approval drafts, directory Chrome executor) and authority spec plus WI-3030 verification checklist.
- WI-3029: New-page gap clustering, intent check tools, quality gate guard, weekly write_new_page eligibility, and new-page spec plus verification checklist.
- WI-3028: On-page evidence tools, CTR gap and ranking helpers, `onpage-missing-evidence` guard with run tool evidence, and updated on-page seed task instructions.
- WI-3027: SEO ranking evaluators for `page` and `newPage`, measurement overview seed view, viewable-collection local names aligned to store tables, and baseline/window/verdict/evidence unit specs.
- WI-3026: Index coverage report, index decisions, sitemap staleness submit job, Search Console request-indexing flow with 7-day follow-ups, and `seo.index.*` tools.
- WI-3025: PSI/CrUX experience checks, GA4 daily pull, `seo.psi_run` / `seo.analytics_query`, and landing-conversions seed view.
- WI-3024: Technical SEO crawler with findings, crawl diff, `seo.crawl.*` / `seo.findings_list` tools, seed findings view, and HTTP fixture integration tests.
- WI-3023: Search Console sync job, property match, rankings/index tools, `seo_rankings` store, and recorded analytics fixtures.
- WI-3022: First SEO agent pack (`api/src/agents/seo`) with discovery profile schema, mandatory guard rules, seed catalog, headline metric, fixture site repos, and pack guard context wiring in git.
- WI-3018: Change records with pack evaluators, 15-minute lifecycle job, workspace target locks, `change.revert` approvals, `changes.list` tool, evidence views, and `docs/changes-spec.md`.
- WI-3017: Approvals queue with per-instance modes, pass-start executors, global console screen, `approvals.request` tool, and `docs/approvals-spec.md`.
- WI-3016: Git guard module (preflight, propose, revert, draft), `GuardRule` SDK, `git.propose` tool, bare-origin integration tests, and `docs/git-spec.md`.
- WI-3021: macOS LaunchAgent install/uninstall scripts, sleep-gap interruption and session recheck, daily store backup scheduler (14 retained).
- WI-3019: View JSON schema, query executor, `views.write` tool, instance views API, Chart.js widgets, sanitized markdown, and live `view.updated` SSE updates in the console.
- WI-3014: Per-workspace visible Chrome (`puppeteer-real-browser`), `browser.*` tools, login-wall detection, and pack `blockedUrlPatterns`.
- WI-3010: Data-defined agent kinds in `agent_kinds`, console create/edit/import/export, shareable-tool picker, `git.propose` platform tool, and docs-keeper example with integration pass test.
- WI-3009: Agents console screen with enable/disable, SchemaForm for pack settings, workspace add-agent dialog, and `PATCH /api/agents/:kindId`.
- WI-3015: Gmail send, wait alerts with episode dedupe, resume API and console button, `mail.send` through approvals, shared `contacts` ledger with pack rules, and `docs/mail-spec.md`.
- WI-3013: Google OAuth connections with `$APP_HOME/secrets.json`, scope union and reconnect flow, backoff/quota request wrapper, connections API and Settings UI.
- WI-3011: Task catalog API with version history, pack seed idempotency tests, and global tasks console with filters, tool picker, and enable/disable.
- WI-3008: Per-instance SSE session stream with Last-Event-ID resume, queued chat with cancel-pass, transcript API, and ConversationPanel in the instance view.
- WI-3007: Unified tool registry, MCP stdio bridge, per-pass allowlists, scoped store context, redacted run records, and built-in platform tools.
- WI-3006: ACP `agent acp` sessions per instance with permission policy, restart backoff, transcripts, fake ACP agent, and `acp-spike` notes.
- WI-3005: Instances API with requirement checks, ajv settings, state machine, profile manual overrides, budget counters, and `instance.created` events.
- WI-3004: Pack SDK (`AgentPack`, `defineAgentPack`), agent registry with validation and namespacing, seed task/view sync, test pack, `GET /api/agents`, `docs/agents/README.md`.
- WI-3003: Workspaces API and store documents, git path inspection, per-workspace write lock, console add/list/settings UI.
- WI-3002: SQLite JSON store (`SqliteStore`, `StoreService`), `EventsService`, `npm run backup-store`, SDK store/event types, unit and crash integration tests.
- WI-3001: Scaffolded npm workspaces, Nest API with 15 core module skeletons, pack SDK entry, ESLint pack boundary, rotating logs, Vue console shell routes, and root `npm test`.