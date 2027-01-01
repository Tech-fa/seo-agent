# Views (FR-VIEW-01 – FR-VIEW-04, NFR-SEC-04)

JSON view documents rendered by built-in console widgets. Agents and packs publish views; the API validates schema, runs declarative queries over allowed collections only, and pushes `view.updated` on the instance SSE stream.

## View document

Stored in collection `views` (`api/src/core/agents/seed-sync.ts`). Body:

- `id`, `kind`, `title`, optional `description`, optional `instanceId` / `workspaceId`
- `body.widgets[]`: `{ type, title?, query?, options? }`

Widget `type`: `table` | `line` | `bar` | `beforeAfter` | `list` | `markdown` | `stat`.

`table` uses `options.columns` for the columns to show, in order; without them it shows every field. `list` uses `options.labelField` and `options.emptyText`.

`markdown` uses `options.content` (sanitized in console; D1: no remote images).

## Declarative query

Executed only by the API (`POST /api/instances/:id/views/query`):

- `collection` — platform: `runs`, `changes`, `approvals`, `contacts`; pack: namespaced `viewableCollections`
- `filter`, `dateRange`, `groupBy`, `metrics` (`sum` | `avg` | `weightedAvg` | `count`), `sort`, `limit` (max 5,000 rows, D2)
- Scoped to the instance `workspaceId` + `instanceId`
- A pack may give a viewable collection `unmeasuredFields(ctx)`: number fields that nothing records for this instance right now. Their zeros, and sums or averages of zero, come back as `"not measured"`, after sorting and cutting. The tool `store.read` does the same. Line and bar charts leave a gap, or say "Not measured" when no value is measured.

## Tools and API

- Builtin `views.write` — ajv schema + collection allowlist; returns `{ ok, errors[{ path, message }] }` or stored view
- `GET /api/instances/:id/views` — list kind + instance views for the console

## Console

- `web/src/components/ViewsPanel.vue` on instance entry; widgets under `web/src/components/widgets/` (Chart.js for charts)
- Live update: SSE event `view.updated` on `/api/instances/:id/stream`

## Tests

- `api/src/core/views/views.schema.spec.ts` (AC-1)
- `api/src/core/views/views.query.spec.ts` (AC-2)
- `web/src/components/widgets/MarkdownWidget.spec.ts` (AC-3)
- `web/src/components/ViewsPanel.spec.ts` (AC-4)