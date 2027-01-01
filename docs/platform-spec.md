# Agent platform: product requirements specification

| | |
|---|---|
| Document | Software requirements specification (functional and non-functional) for the platform |
| Product | A private app on your laptop that runs AI agents on your own repos and folders. Each agent is a pack plugged into the platform. The first pack is the SEO agent |
| Version | 0.2, 2026-12-11 |
| Status | Draft for review by the owner |
| Agent specs | `docs/agents/seo/seo-spec.md` (the SEO agent, first pack) |
| Backlog | `docs/work-items.json` (work items `WI-3001` upwards) |
| Source | `seo-agent-brief.md`, generalised: everything in the brief that is not SEO is platform |

## How to read this document

- **Requirement IDs** are `FR-<AREA>-nn` and `NFR-<AREA>-nn` for the platform, and `FR-<AGENT>-<AREA>-nn` in an agent spec (for example `FR-SEO-IDX-02`). IDs never change meaning; a removed requirement keeps its ID and is marked *withdrawn*.
- **Priority** is MoSCoW: **M** must, **S** should, **C** could.
- **"The platform shall"** is binding. Values marked **(proposed)** are listed in section 9.
- The platform never mentions a specific agent's domain. If a rule only makes sense for SEO, it belongs in the SEO spec.

## 1. Introduction

### 1.1 Purpose

Give you AI employees that work on your own projects on their own, safely, and that you can talk to. The platform does everything every such agent needs: a workspace, an open agent session, a work loop, a task catalog, tools, connections to outside accounts, a browser, mail, guarded git, approvals, measuring the effect of changes, views, and one console. An agent pack adds only what is specific to its job.

### 1.2 Product summary

- A **workspace** is a local folder, usually a git repo, that agents work on. You add it by pasting its absolute path.
- An **agent kind** is a pack: a manifest, a role prompt, a task catalog, tools, data providers, guard rules, action types, change evaluators, a settings schema and views. SEO is the first kind. More kinds are added as packs in code, or as data-defined agents from the console (instructions and tasks over existing tools).
- An **agent instance** is one agent kind assigned to one workspace (for example SEO on the Foures repo). A workspace can have several instances of different kinds.
- Each instance has an open Cursor agent session (`agent acp`) in its workspace, a conversation with you, and a loop: each pass the platform filters the instance's tasks to eligible ones, hands them with the instance's data to the agent, the agent picks one and does it, and the platform records the run.
- Changes to a repo are guarded, built, committed and pushed by the platform, measured by the pack's evaluator, and reverted when they lose. Risky actions wait for your approval.

### 1.3 Goals and success measures

| Goal | Measure |
|---|---|
| A new agent kind is cheap | A data-defined agent runs on a workspace with no code change; a code pack touches only `api/src/agents/<kind>/` |
| Real work every pass | ≥ 90% of passes end `done`, `waiting`, `needs_approval` or `no_op`, not `failed` |
| Safe by construction | 0 forbidden changes pushed; the agent cannot commit, push or force-push |
| Hands-off | You only act for logins, approvals and questions |

### 1.4 Scope

In scope: one user, one laptop; workspaces on the local disk; agent packs in this repo; data-defined agents; connections to Google (Search Console, Analytics, Gmail) for the first pack, with the connection model open to others.

Out of scope: multiple users; hosting the console on a server; a marketplace of third-party packs; agents that run outside a workspace; the 4es customer dashboard; a public page on the Foures site.

## 2. Overall description

### 2.1 Product context

```
 Vue console ──HTTP/SSE──► Nest API (127.0.0.1)
                              │
   platform core              │                                agent packs
  ┌───────────────────────────┴──────────────────────────┐    ┌──────────────────────┐
  │ store · workspaces · agents (registry) · instances    │◄───│ seo (first pack)     │
  │ loop · tasks · agent-session (ACP) · tools (MCP)      │    │ <next pack> ...      │
  │ connections · browser · mail · git+guard · approvals  │    │ data-defined agents  │
  │ changes (tracking) · views · console API              │    └──────────────────────┘
  └──────────────┬───────────────────────────────────────┘
                 │ stdio JSON-RPC (ACP), one per instance
          `agent acp` (cwd = workspace) ──MCP──► platform tools + pack tools
```

### 2.2 Users

One user, you. No customer sees the console.

### 2.3 Operating environment

macOS laptop, Node 22, Google Chrome, the Cursor CLI (`agent`) logged in, git authenticated for each workspace's origin. The app runs while the laptop is awake and resumes after sleep.

### 2.4 Design and implementation constraints

- NestJS 11 (TypeScript) API and Vue 3 (Vite, TypeScript) console in one repo, npm workspaces `api` and `web`.
- Platform modules live in `api/src/core/<module>/`; packs live in `api/src/agents/<kind>/` and depend only on the platform's public interfaces (the pack SDK), never on another pack.
- Data is JSON documents (no migrations for a new field).
- The model is reached only through the Cursor CLI in ACP mode, one open session per instance.
- Safety rules are enforced in code on the diff and on every tool call, not only in prompts.
- The console has no per-pack Vue code: pack screens are settings forms generated from the pack's schema, and views.

### 2.5 Assumptions and dependencies

- `agent acp` speaks the Agent Client Protocol (JSON-RPC 2.0 over stdio) and accepts MCP servers in `session/new`. WI-3006 proves this first and stops with a question if it does not hold.
- A pack that needs an outside account declares it; you connect the account once in the console.

## 3. Functional requirements

### 3.1 Workspaces (WS)

| ID | Requirement | P |
|---|---|---|
| FR-WS-01 | You shall add a workspace by pasting an absolute path. The platform shall refuse a path that does not exist or is already a workspace (also through a symlink), and say why. | M |
| FR-WS-02 | A workspace shall record whether it is a git work tree, its origin remote and its checked-out branch; a pack that requires git refuses a workspace without it. | M |
| FR-WS-03 | A workspace shall have a name, a publish branch (default: the branch checked out when added), a build command, and its instances. | M |
| FR-WS-04 | A workspace can be paused (all its instances stop passing), resumed and archived. Archiving closes its sessions and keeps all documents. | M |
| FR-WS-05 | At most one pass that can write (files, git, browser) runs at a time per workspace, so two agents never edit the same repo or drive the same browser at once. | M |

### 3.2 Agent kinds and packs (AGT)

| ID | Requirement | P |
|---|---|---|
| FR-AGT-01 | An agent kind shall be defined by a pack with a manifest: id, name, version, description, role prompt, workspace requirements (git, connections and scopes), and the platform capabilities it uses. | M |
| FR-AGT-02 | A pack may contribute: a seed task catalog, tools, summary providers for the pass prompt, guard rules, action types (each with a default approval mode and a budget key), change evaluators, a discovery task, a settings schema (JSON Schema with defaults), seed views, and scheduled jobs. | M |
| FR-AGT-03 | The platform shall discover packs at start from `api/src/agents/*`, validate each manifest and contribution, and refuse a pack that is invalid, naming the problem, without stopping the other packs. | M |
| FR-AGT-04 | The console shall list agent kinds with their description, requirements, version and whether they are enabled; a disabled kind gets no passes. | M |
| FR-AGT-05 | A pack's tools, collections, settings keys, action types and events shall be namespaced by its kind id, so two packs never collide. | M |
| FR-AGT-06 | When a pack's version changes, its seed tasks and views are upgraded without overwriting what you edited (same rule as FR-TASK-02). | M |

### 3.3 Data-defined agents (CUST)

| ID | Requirement | P |
|---|---|---|
| FR-CUST-01 | You shall be able to create an agent kind from the console without code: name, description, role prompt, workspace requirements, tasks, the existing tools it may use, budgets and approval modes. | S |
| FR-CUST-02 | A data-defined agent runs through the same loop, session, guard and approvals as a code pack, and can only use tools that already exist. | S |
| FR-CUST-03 | A data-defined agent can be exported to and imported from a JSON file. | C |

### 3.4 Agent instances (INS)

| ID | Requirement | P |
|---|---|---|
| FR-INS-01 | You shall assign an agent kind to a workspace, creating an instance. The platform checks the kind's workspace requirements and its connections first, and says what is missing. | M |
| FR-INS-02 | An instance shall have settings validated by its kind's schema, with the kind's defaults; the console renders the form from the schema. | M |
| FR-INS-03 | An instance has a state: idle, running (with the task), waiting (with a reason), paused, archived. | M |
| FR-INS-04 | Creating an instance opens its session and queues the kind's discovery task, if it has one, as its first pass. | M |
| FR-INS-05 | Discovery results are stored as the instance profile; you can correct any value, and your value wins over later discovery. | M |
| FR-INS-06 | Instances on the same workspace can read each other's recent run summaries and open changes, so one agent knows what another just changed. | S |

### 3.5 Agent session (SES)

| ID | Requirement | P |
|---|---|---|
| FR-SES-01 | The platform shall spawn `agent acp` per instance with the workspace as working directory, speak JSON-RPC 2.0 over stdio, and keep the process open between passes. | M |
| FR-SES-02 | The session shall be created with the platform's MCP server so the agent can call platform and pack tools. | M |
| FR-SES-03 | The console shall stream the session's messages, plans and tool calls live, for passes and chat. | M |
| FR-SES-04 | You shall be able to message an instance at any time. During a pass the message is queued for when the turn ends, unless you choose to cancel the pass. | M |
| FR-SES-05 | The platform shall answer the agent's permission requests by policy: edits inside the workspace are allowed; `git commit`, `push`, `reset`, `rebase`, branch switches, deleting tracked files and anything outside the workspace are denied. Every decision is logged. | M |
| FR-SES-06 | A session that exits or stops answering shall be restarted and the interrupted pass recorded `failed`. After 3 restarts in an hour the instance waits. | M |
| FR-SES-07 | Each instance's transcript shall be stored. | M |

### 3.6 Tools (TOOL)

| ID | Requirement | P |
|---|---|---|
| FR-TOOL-01 | Platform modules and packs register tools (name, description, input schema, read-only flag, handler) in one registry; the MCP server exposes them to sessions. | M |
| FR-TOOL-02 | A pass only offers the tools its task allows; chat turns offer read-only tools; any other call is refused. | M |
| FR-TOOL-03 | A tool handler receives the calling instance, workspace and run, and can only read and write that instance's data unless the tool is declared workspace-wide. | M |
| FR-TOOL-04 | Every tool call is recorded on the run with its arguments (secrets removed) and a result summary. | M |

### 3.7 Task catalog (TASK)

| ID | Requirement | P |
|---|---|---|
| FR-TASK-01 | A task is a document: id, agent kind, name, group, instructions, what done looks like, allowed tools, limits (cooldown, budget key it spends, action type that may need approval, data it requires), enabled, version. | M |
| FR-TASK-02 | Each pack's seed tasks are added on start without overwriting tasks you edited. | M |
| FR-TASK-03 | A global tasks screen lists every task of every kind, filterable by kind and group, and lets you add, edit, duplicate, enable and disable. Editing keeps the previous version; the next pass sees the change. | M |

### 3.8 Loop (LOOP)

| ID | Requirement | P |
|---|---|---|
| FR-LOOP-01 | The platform shall run passes per instance while it runs. A pass starts when the instance and its workspace are idle, not paused, not waiting, the workspace write lock is free, and the instance's pass interval has passed. | M |
| FR-LOOP-02 | Before the agent chooses, the platform filters the instance's tasks to eligible ones: enabled, tools available, cooldown over, budget left, target not locked, required data present, plus any eligibility rules the pack adds. | M |
| FR-LOOP-03 | The pass prompt contains the kind's role prompt, the eligible tasks with their last run, and a data summary from the platform's and the pack's summary providers, within a size limit. | M |
| FR-LOOP-04 | The agent shall choose exactly one eligible task and give a reason citing the data. A choice outside the list is refused and asked once more; then the pass fails. | M |
| FR-LOOP-05 | One pass does one task. The run records task, reason, start and end, tool calls, changes, commits, outcome (`done`, `waiting`, `needs_approval`, `no_op`, `failed`, `cancelled`) and a summary. | M |
| FR-LOOP-06 | Budgets are named counters per instance (per day or per week) declared by packs; an action that would exceed one makes its task ineligible. | M |
| FR-LOOP-07 | At most N passes run at once across all instances (default 1, proposed). | S |
| FR-LOOP-08 | A pass times out (default 30 minutes, proposed), is cancelled and recorded `failed`. | M |
| FR-LOOP-09 | After sleep or restart the loop resumes; a pass that was running is recorded `failed` (interrupted). | M |

### 3.9 Connections (CON)

| ID | Requirement | P |
|---|---|---|
| FR-CON-01 | A connection is an outside account (first: Google with OAuth for a desktop client). Packs declare the provider and scopes they need; the platform asks for the union of scopes of enabled packs. | M |
| FR-CON-02 | Tokens are refreshed automatically; an expired or revoked connection sets the instances that need it waiting with a reconnect message. | M |
| FR-CON-03 | Platform modules and packs get an authenticated client from the connections module and never read tokens themselves. | M |
| FR-CON-04 | The settings screen shows each connection, its scopes, the packs using it, and connect, reconnect and disconnect. | M |

### 3.10 Browser (BRW)

| ID | Requirement | P |
|---|---|---|
| FR-BRW-01 | The browser module opens visible Chrome with `puppeteer-real-browser` `connect`, with a persistent profile per workspace, so logins survive restarts. | M |
| FR-BRW-02 | Agents drive the browser only through tools: open, read (text, links, forms), screenshot, click, type, wait, download. | M |
| FR-BRW-03 | A login wall or second factor (sign-in URLs, password and code fields) stops the tool and sets the instance waiting `login`. The platform never stores or types your passwords and never solves captchas. | M |
| FR-BRW-04 | Packs can declare URL patterns the browser refuses for their instances. | S |

### 3.11 Mail and human alerts (MAIL)

| ID | Requirement | P |
|---|---|---|
| FR-MAIL-01 | When an instance starts waiting for you (login, second factor, captcha, a question it marks urgent), the platform emails you once through the Gmail API with the instance, the reason and what to do; no further email until that wait ends. | M |
| FR-MAIL-02 | The wait ends when you press resume or the platform sees the cause is gone (for a login, the browser no longer shows the wall). Other instances keep running throughout. | M |
| FR-MAIL-03 | Agents send email only through a mail tool that sends from your account, through approvals when the pack's action type says so, and stores the message id. | M |
| FR-MAIL-04 | A contact ledger shared by all agents records every email sent to someone other than you; it refuses a second first contact to the same address or domain within the pack's rule, at most one follow-up, and never contacts an address or domain marked do-not-contact. Emails identify the sender truthfully and include a one-line opt-out. | M |
| FR-MAIL-05 | Optional, off by default: one email a week to you, at the day and time you set, with the changes made, verdicts, waiting approvals and failed or stuck runs of each instance, and a part a pack can add. It is made from stored data, is sent late when the laptop slept, and is never sent twice. | S |

### 3.12 Git and guard (GIT)

| ID | Requirement | P |
|---|---|---|
| FR-GIT-01 | Before a change, the platform checks the checked-out branch is the workspace's publish branch, the tree is clean, and fast-forwards from origin; otherwise the pass ends `waiting` with the reason and nothing is touched. | M |
| FR-GIT-02 | The agent edits files and then proposes the change; the platform runs the guard, the workspace build command, and commits only the files of that change with a message naming the instance and task and the trailer `Agent-Change: <change id>`. | M |
| FR-GIT-03 | The platform pushes without force; a rejected push is retried once after a fast-forward pull, otherwise the commit stays local and the instance waits. | M |
| FR-GIT-04 | The agent itself never commits or pushes (FR-SES-05). | M |
| FR-GIT-05 | A change can be reverted with `git revert` of its commit, guarded, built and pushed; a conflict aborts the revert and the instance waits. | M |

### 3.13 Safety (SAFE)

| ID | Requirement | P |
|---|---|---|
| FR-SAFE-01 | The guard applies platform rules to every diff: no file outside the workspace, no file matching secret patterns (`.env`, keys, credentials), no deletion of more than the pack allows, no change to git configuration or hooks. | M |
| FR-SAFE-02 | Packs add their own guard rules (for SEO: robots, noindex, canonicals, redirects, URL changes). The guard is fail-closed: a file it cannot check in a guarded category is refused. | M |
| FR-SAFE-03 | Force-push does not exist anywhere in the platform. | M |
| FR-SAFE-04 | A refused diff is discarded (files restored, new files of the change removed) and recorded with the rule it broke. | M |
| FR-SAFE-05 | Platform rules and the rules a pack marks mandatory cannot be turned off from the console; you can add rules. | M |

### 3.14 Approvals (APR)

| ID | Requirement | P |
|---|---|---|
| FR-APR-01 | Every action type (platform: repo change, email, browser form submission; plus the pack's) has an approval mode per instance: `auto` or `approve`, defaulting to the pack's value. | M |
| FR-APR-02 | An action that needs approval ends the pass `needs_approval` with a draft you can see in full (a diff on a local draft branch, an email, a form plan). You can approve, edit then approve, or reject with a note. | M |
| FR-APR-03 | Approved drafts are carried out at the start of the instance's next pass, through the same guard; rejections and notes are shown to the agent on later passes. | M |
| FR-APR-04 | One approvals screen lists drafts from every instance. | M |

### 3.15 Change tracking (CHG)

| ID | Requirement | P |
|---|---|---|
| FR-CHG-01 | Every committed change is a change record: instance, kind of change, files, targets (for example URLs), commit, and a baseline captured by the pack's evaluator. | M |
| FR-CHG-02 | The pack's evaluator decides when a change is live, when its observation window starts and ends, and its verdict: keep, revert or inconclusive. | M |
| FR-CHG-03 | A target under observation is locked: no other change to it from any instance until the verdict. | M |
| FR-CHG-04 | A revert verdict triggers FR-GIT-05 automatically, unless the pack's action type for reverts needs approval. | M |
| FR-CHG-05 | Each verdict stores its before-and-after evidence and is shown as a view. | M |

### 3.16 Views (VIEW)

| ID | Requirement | P |
|---|---|---|
| FR-VIEW-01 | Agents and packs create or update views: JSON documents of widgets (table, line chart, bar chart, before/after, list, markdown, stat) bound to declarative store queries. | M |
| FR-VIEW-02 | Views are validated against a schema and contain no code; the console renders them with built-in widgets. | M |
| FR-VIEW-03 | The running console shows a new or updated view without reload or release. | M |
| FR-VIEW-04 | A pack can register store collections and fields as readable by views; other collections are not readable. | M |

### 3.17 Console (UI)

| ID | Requirement | P |
|---|---|---|
| FR-UI-01 | Home: every workspace with its instances, each with state (running with task, idle, waiting and why, paused), last and next pass, pending approvals, and one headline metric the pack provides. | M |
| FR-UI-02 | Instance entry: live session and chat, runs with detail, changes with verdicts, profile, settings (generated from the schema), and the instance's views. | M |
| FR-UI-03 | Agents screen: kinds and data-defined agents, enable and disable, create a data-defined agent. | M |
| FR-UI-04 | Global tasks screen (FR-TASK-03), approvals (FR-APR-04), connections and defaults (FR-CON-04). | M |

## 4. Non-functional requirements

### 4.1 Security and privacy (SEC)

| ID | Requirement | P |
|---|---|---|
| NFR-SEC-01 | The API and console listen on 127.0.0.1 only. | M |
| NFR-SEC-02 | Tokens and secrets are stored in a file readable only by your user (mode 600), never in a workspace, a log, a transcript, a prompt or a view. | M |
| NFR-SEC-03 | Tool results and logs redact tokens, cookies and credentials in URLs. | M |
| NFR-SEC-04 | Views and agent messages render without executing code. | M |

### 4.2 Reliability (REL)

| ID | Requirement | P |
|---|---|---|
| NFR-REL-01 | A crash or restart loses no committed document; writes are atomic. | M |
| NFR-REL-02 | Instances are isolated: a failure, wait or crash in one never stops another, and a broken pack never stops the others. | M |
| NFR-REL-03 | The app can start at login (a launchd agent installed with one command) and resumes the loop. | S |

NFR-REL-03 is implemented on macOS via `npm run install-agent` (`api/scripts/launchd.ts`), sleep-gap handling in the loop (`docs/operations-spec.md`), and daily store backups (14 retained).

### 4.3 Observability (OBS)

| ID | Requirement | P |
|---|---|---|
| NFR-OBS-01 | Every pass, tool call, permission decision, guard refusal, commit, push, revert, approval and email is recorded with time, workspace and instance. | M |
| NFR-OBS-02 | The app writes a rotating log and shows the last errors in the console. | M |

### 4.4 Pacing (PACE)

| ID | Requirement | P |
|---|---|---|
| NFR-PACE-01 | Outside APIs are called within their quotas with backoff on 429 and 5xx; the connections module offers this to every caller. | M |
| NFR-PACE-02 | A pass with no eligible task ends `no_op` without prompting the agent. | M |

### 4.5 Extensibility (EXT)

| ID | Requirement | P |
|---|---|---|
| NFR-EXT-01 | The pack SDK (`api/src/core/sdk`) is the only import a pack may use from the platform; a lint rule enforces it. | M |
| NFR-EXT-02 | A test pack in the test suite exercises every contribution type of FR-AGT-02, so a platform change that breaks the contract fails the tests. | M |
| NFR-EXT-03 | `docs/agents/README.md` explains how to write a pack, with the test pack as the worked example. | M |

### 4.6 Maintainability (MNT)

| ID | Requirement | P |
|---|---|---|
| NFR-MNT-01 | `npm test` at the repo root runs the API (Jest) and console (Vitest) tests and passes. | M |
| NFR-MNT-02 | Each core module exposes a service interface; other modules use the interface, not its internals. | M |
| NFR-MNT-03 | The project skill `.cursor/skills/seo-agent/SKILL.md` describes the modules, packs, commands and decisions as they are. | M |

## 5. Data (documents)

Platform collections: `workspaces`, `agent_kinds` (data-defined agents and pack state), `instances`, `tasks`, `task_versions`, `runs`, `transcripts`, `changes`, `approvals`, `contacts` (the ledger), `views`, `events`. Every document has `id`, `createdAt`, `updatedAt`, and `workspaceId` and `instanceId` where they apply. Pack collections are named `<kind>_<name>` (for example `seo_rankings`).

**`workspaces` document body** (FR-WS-01–05): `path` (absolute path as entered), `realPath` (resolved path for deduplication, including via symlinks), `state` (`active` | `paused` | `archived`), `git` (whether the folder is a git work tree), `gitOrigin` and `gitBranch` (origin URL stored without userinfo; branch at add time), `name`, `publishBranch`, `buildCommand` (empty until discovery or set in the console), `writeLock` (`null` or `{ holderRunId, heartbeatAt }`; heartbeat older than two minutes is stale and may be taken over or cleared on platform start).

**`instances` document body** (FR-INS-01–03, FR-INS-05): see `docs/instances-spec.md` for settings validation, state machine, profile manual overrides, budget counters, and `/api/instances` routes.

## 6. External interfaces

| Interface | Use |
|---|---|
| Cursor CLI `agent acp` | ACP over stdio: `initialize`, `session/new` (cwd, mcpServers), `session/prompt`, `session/update`, `session/cancel`, `session/request_permission` |
| MCP | The platform's tool server, reached by the session through a stdio bridge |
| Google OAuth | Connections; the first scopes come from the SEO pack (Search Console, Analytics read-only) and the platform (Gmail send) |
| Gmail API | `users.messages.send` |
| Chrome via `puppeteer-real-browser` | Browser tools |
| git | On each workspace |

## 7. Modules

| Core module (`api/src/core/`) | Boundary |
|---|---|
| `store` | JSON documents, queries, transactions, events |
| `workspaces` | paths, git facts, settings, write lock |
| `agents` | pack discovery and registry, data-defined agents, the pack SDK |
| `instances` | kind on workspace, settings by schema, state, profile |
| `tasks` | catalog, versions, seeds |
| `loop` | scheduling, eligibility, prompt, choice, runs, budgets |
| `agent-session` | `agent acp` processes, ACP client, permission policy, transcripts |
| `tools` | registry, MCP bridge, allowlists, call records |
| `connections` | OAuth, tokens, clients with backoff |
| `browser` | Chrome per workspace, login-wall detection |
| `mail` | Gmail send, human alerts, contact ledger |
| `git` | preflight, guard, build, commit, push, revert, draft branches |
| `approvals` | drafts, decisions, execution |
| `changes` | change records, evaluator hooks, locks, verdicts |
| `views` | schema, query executor, live updates |

Packs: `api/src/agents/<kind>/` (first: `seo`). Console areas: home, instance entry, agents, tasks, approvals, settings.

## 8. Changes from the first draft (v0.1, SEO only)

1. Sites became workspaces plus instances, so several agents can share one repo.
2. Everything SEO-specific (Search Console data, crawl, index, on-page, new pages, outreach rules, ranking verdicts, SEO guard rules) moved to the SEO pack and its own spec.
3. Measuring and reverting changes became a platform feature with a pack evaluator; SEO's ranking verdict is one evaluator.
4. The outreach ledger became a contact ledger shared by all agents, so two agents never email the same person.
5. Google became a connection that packs request scopes from.
6. One write pass per workspace, so two agents never edit one repo at the same time.
7. Packs can be written in code, or defined as data from the console.

## 9. Open questions and proposed values

| # | Question | Proposed |
|---|---|---|
| Q1 | Data store | SQLite (better-sqlite3), one table per collection with JSON bodies queried with JSON functions |
| Q2 | Loop defaults | Pass interval 30 minutes per instance; at most 1 pass running across all instances; pass timeout 30 minutes |
| Q3 | Browser profile per workspace or per instance? | Per workspace (logins belong to the project, and the write lock stops two agents using it at once) |
| Q4 | Product and repo name | The repo stays `seo-agent` for now; rename once you choose a name (only the ticket-runner project path changes) |
| Q5 | Second agent kind | Not chosen; WI-3010 proves the platform with a data-defined example agent |

## Appendix A. Delivery roadmap (epics)

| Epic | Name | Items |
|---|---|---|
| E01 | Foundation | WI-3001 to WI-3003 |
| E02 | Agent framework | WI-3004 to WI-3010 |
| E03 | Loop and tasks | WI-3011, WI-3012 |
| E04 | Platform capabilities | WI-3013 to WI-3019 |
| E05 | Console and operations | WI-3020, WI-3021 |
| E06 | SEO agent | WI-3022 to WI-3030 (spec `docs/agents/seo/seo-spec.md`) |
| E07 | First run | WI-3031 |

## Appendix B. Glossary

- **Workspace:** a local folder, usually a git repo, that agents work on.
- **Agent kind:** a type of agent, defined by a pack in code or as data from the console.
- **Pack:** the code of an agent kind in `api/src/agents/<kind>/`, built only on the pack SDK.
- **Instance:** one agent kind assigned to one workspace, with its own session, settings, loop and history.
- **Pass:** one loop turn for one instance; the agent picks one eligible task and does it.
- **Task:** a catalog entry describing a piece of work, its tools and limits.
- **Eligible:** a task the platform allows this pass.
- **Tool:** a function exposed to the agent through MCP by the platform or a pack.
- **Guard:** the check that refuses forbidden diffs, with platform rules and pack rules.
- **Change record:** one committed change with its baseline, window and verdict.
- **Evaluator:** the pack code that decides when a change is live and whether to keep or revert it.
- **Approval queue:** drafts waiting for your decision.
- **Contact ledger:** every email agents sent to other people, used to avoid repeats.
- **View:** a JSON document of widgets the console renders.
- **ACP:** Agent Client Protocol, JSON-RPC over stdio between the platform and `agent acp`.
- **MCP:** Model Context Protocol, how the platform offers tools to the agent.
