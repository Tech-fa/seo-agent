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

## Layout

- `api/` — NestJS 11 API
- `web/` — Vue 3 console
- `docs/platform-spec.md` — platform requirements
- `docs/agents/seo/seo-spec.md` — first pack

## Docs

See `docs/platform-spec.md` for modules, security constraints, and backlog (`docs/work-items.json`).