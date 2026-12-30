# Agent platform (seo-agent)

Private laptop app that runs AI agent packs on your own repos. The first pack is the SEO agent. Platform code lives under `api/src/core/`; packs live under `api/src/agents/<kind>/` and may import the platform only through `api/src/core/sdk`.

## Prerequisites

- Node.js 22+
- npm 10+

## Setup

```bash
npm install
```

App data (store, logs, secrets, Chrome profiles) defaults to `~/.agent-platform`. Override with `APP_HOME`.

## Commands

| Command | Description |
|---|---|
| `npm run dev` | API on `127.0.0.1:3100` and Vite console on `127.0.0.1:5173` (proxies `/api`) |
| `npm run build` | Build console and API |
| `npm run start` | Run API in production (serves `web/dist` when present) |
| `npm test` | Jest (api) + Vitest (web) |
| `npm run lint` | ESLint for api and web |
| `npm run backup-store -w api` | One-off SQLite store backup |
| `npm run install-agent` | macOS: install LaunchAgent (login + KeepAlive); run after `npm run build` |
| `npm run uninstall-agent` | macOS: remove LaunchAgent |

## CI

GitHub Actions (`.github/workflows/ci.yml`) runs on every pull request and on every push to `main`, on Node 22 after `npm ci`:

| Check | Runs |
|---|---|
| `api` | `npm run lint -w api`, `npm run build -w api`, `npm test -w api` |
| `web` | `npm run lint -w web`, `npm run build -w web`, `npm test -w web` |

The tests need no Google credentials, no signed-in Chrome and no LaunchAgent. Two tests that open a visible Chrome are skipped in CI.

## macOS operations

The API can run under a user LaunchAgent so agents resume after reboot or sleep without manual `npm run start`. See `docs/operations-spec.md` for install/uninstall, sleep detection, and daily store backups (14 retained).

## Layout

- `api/` — NestJS 11 API
- `web/` — Vue 3 console
- `docs/platform-spec.md` — platform requirements
- `docs/agents/seo/seo-spec.md` — first pack

## Docs

See `docs/platform-spec.md` for modules, security constraints, and backlog (`docs/work-items.json`).