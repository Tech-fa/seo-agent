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
- **Pack boundary:** Packs import the platform only through `api/src/core/sdk`. ESLint enforces this; core never imports `api/src/agents/**`.
- **No secrets in repo, logs, prompts, or views.**

## Repository layout

```text
api/src/core/<module>/     # 15 platform modules (skeletons in WI-3001)
api/src/core/sdk/          # only platform import allowed for packs
api/src/agents/<kind>/     # packs (empty until SEO pack items)
web/src/                   # Vue 3 console (no per-pack Vue)
docs/platform-spec.md
docs/work-items.json
```

Core modules (spec §7): `store`, `workspaces`, `agents`, `instances`, `tasks`, `loop`, `agent-session`, `tools`, `connections`, `browser`, `mail`, `git`, `approvals`, `changes`, `views`.

## Commands

| What | Command |
|---|---|
| Install | `npm install` |
| Dev (API + console) | `npm run dev` |
| Build | `npm run build` |
| Production API | `npm run start` |
| All tests | `npm test` |
| Lint | `npm run lint` |

Ticket runner uses `npm test` as `--test-cmd` unless a ticket says otherwise.

## Tech stack (D1)

- **API:** Node 22, NestJS 11, TypeScript strict, Jest; later better-sqlite3, MCP, etc.
- **Console:** Vue 3 script setup, TypeScript, Vite, Vue Router 4, Pinia, Vitest.
- **Agent runtime:** Cursor CLI `agent acp` (later work items).

## Decisions

- **D1:** Node 22, NestJS 11, TS strict, Jest; Vue 3, Vite, Router 4, Pinia, Vitest.
- **D2:** `$APP_HOME` default `~/.agent-platform` for store, logs, secrets, profiles.
- **D3:** API never binds `0.0.0.0`; port `3100`; console dev `5173`.
- **D4:** Core in `api/src/core`, packs in `api/src/agents/<kind>`; packs use only `api/src/core/sdk`.

## Gotchas

- Dev: Vite proxies `/api` to the API; production serves `web/dist` from Nest when built.
- `LoggingService` writes daily rotating files under `$APP_HOME/logs` (14 days); console shows recent errors via `GET /api/logs/errors`.

## Changelog

- WI-3001: Scaffolded npm workspaces, Nest API with 15 core module skeletons, pack SDK entry, ESLint pack boundary, rotating logs, Vue console shell routes, and root `npm test`.