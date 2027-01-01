# Connections (platform)

Implements FR-CON-01–04 with secrets in `$APP_HOME/secrets.json` (mode `600`).

## Scope union

Required Google scopes = `PLATFORM_GOOGLE_SCOPES` (`gmail.send`) ∪ scopes from **enabled** packs' `manifest.requires.connections` for provider `google`. When the union grows, the connection becomes `reconnect_needed` and instances whose kind requires that provider move to `waiting` with reason `reconnect`.

## Storage

| Location | Contents |
|---|---|
| `$APP_HOME/secrets.json` | `google.clientId`, `google.clientSecret`, `google.refreshToken`; optional `pageSpeedInsightsApiKey` for SEO PageSpeed Insights |
| Store collection `connections` | Provider id document: `status`, `grantedScopes`, `connectedAt` (no tokens) |

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/connections` | List connections with required/granted scopes and using packs |
| POST | `/api/connections/:provider/connect` | Start loopback OAuth; returns `authorizationUrl` |
| POST | `/api/connections/:provider/reconnect` | Same flow for expanded scopes |
| POST | `/api/connections/:provider/disconnect` | Clear refresh token and mark missing |

## Pack / module usage

- `IConnectionsService.getClient(provider, scopes)` returns a googleapis OAuth2 client, whose requests stop after two minutes without an answer; packs must not read `secrets.json`.
- `IConnectionsService.getPageSpeedInsightsApiKey()` returns the PSI key when set.
- `IConnectionsService.request(fn, { quotaKey, quotaPerDay })` wraps outbound HTTP with 408/429/5xx backoff (1s → 16s + jitter, five retries). A 429 for a used-up daily limit is not retried. With `onlyRetryRefused` (sending email) only a 429 is retried, because after another error the work may be done already. `maxRetries` lowers the number of retries.

## Console

`web/src/views/settings/Connections.vue` on the global Settings route lists connections and connect / reconnect / disconnect actions.