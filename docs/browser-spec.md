# Browser (platform)

Implements FR-BRW-01–04: one visible Chrome per workspace, agent tools, login-wall detection, pack URL blocks.

## Runtime

| Setting | Value |
|---|---|
| Library | `puppeteer-real-browser` `connect` |
| Headless | `false` (visible Chrome) |
| Profile | `$APP_HOME/chrome/<workspaceId>` |
| Start | Lazy on first tool use |
| Idle close | 10 minutes after last tool activity |
| Serialization | Workspace write lock (one writing pass at a time) |

## Tools

Registered as platform tools (`browser.*`): `open`, `read`, `screenshot`, `click`, `type`, `waitFor`, `download`.

- After every navigation (`open`, `click`), HTML and URL are scanned for login walls, second factor, or captcha.
- Walls return `{ status: 'login_required' \| 'captcha', url }` and move the instance to `waiting` (`login` or `captcha`).
- `browser.type` refuses password and one-time-code fields (never stores or types secrets).
- Downloads and screenshots go under `$APP_HOME/runs/<runId>/`.

## Pack blocks

`manifest.blockedUrlPatterns` (glob, `*` suffix) — `browser.open` throws `browser_url_blocked` for matching URLs on that kind's instances only.

## Module layout

| File | Role |
|---|---|
| `browser.service.ts` | Workspace sessions, tool registration entry |
| `browser-tools.ts` | Tool handlers |
| `login-wall.ts` | Wall detection (unit-tested fixtures) |
| `puppeteer-driver.ts` | Real Chrome driver |
| `url-patterns.ts` | Blocked URL matching |

## Tests

- `login-wall.spec.ts` — AC-2
- `browser.tools.spec.ts` — AC-3, AC-4
- `api/test/browser.int-spec.ts` — AC-1 (skipped when `CI` is set; requires laptop Chrome)