# Agent instances (FR-INS-01–03, FR-INS-05)

An **instance** binds one enabled **agent kind** to one **workspace**. Instances own validated **settings**, a **state**, an optional **profile**, and per-period **budget counters**.

## Store collection `instances`

| Field | Description |
|---|---|
| `workspaceId` | Owning workspace |
| `kindId` | Agent kind id (pack manifest id) |
| `settings` | JSON object validated with ajv against the kind `settingsSchema` (`useDefaults: true`, unknown keys refused) |
| `state` | State machine payload (see below) |
| `profile` | Map of field name → `{ value, manual?, suggestion? }` |
| `budgetCounters` | Map of namespaced budget key → `{ day?, week? }` counters |

Event: `instance.created` with `{ kindId }` in the instance scope.

## Requirements (FR-INS-01)

On `POST /api/instances` the platform checks:

1. Kind exists and is **enabled**
2. Workspace exists and is not archived
3. No other non-archived instance of the same kind on the workspace (D2)
4. **Git** requirement: when `requires.git` is true, the workspace must be a git work tree with origin and branch (see `IWorkspacesService.meetsGitRequirement`)
5. **Connections**: every `requires.connections` entry must be satisfied via `IConnectionsService.missingConnections` (see `docs/connections-spec.md`)

Refusal code `INSTANCE_REQUIREMENTS_NOT_MET` includes `missing: string[]` listing every item.

## Settings (FR-INS-02)

- Create applies schema defaults when settings are omitted or partial
- `PATCH /api/instances/:id` replaces fields in `settings` after merge; full object re-validated
- Invalid settings → `INSTANCE_SETTINGS_INVALID` with `issues: [{ path, message }]`

## State (FR-INS-03)

Statuses: `idle`, `running` (+ `taskId`), `waiting` (+ `reason`, optional `detail`), `paused` (+ optional `pausedBy`), `archived`.

Allowed transitions:

| From | To |
|---|---|
| idle | running, waiting, paused, archived |
| running | idle, waiting, paused, archived |
| waiting | idle, paused, archived |
| paused | idle, archived |
| archived | (none) |

Workspace pause sets instances to `paused` with `pausedBy: 'workspace'`. Workspace resume returns those instances to `idle`.

## Profile (FR-INS-05)

- `PATCH /api/instances/:id/profile` sets field values and marks them `manual: true`
- Discovery writes (via `writeDiscoveryProfile` / future profile tools) update non-manual fields; manual fields keep `value` and store the discovered value in `suggestion`

## Budget counters (WI-3005)

- `incrementBudget(instanceId, namespacedBudgetKey, period)` bumps the counter for the local calendar **day** or ISO **week** (D3)
- `budgetLeft(instanceId, key, period, limit)` returns remaining allowance for the current period

## HTTP API

| Method | Path | Body |
|---|---|---|
| GET | `/api/instances?workspaceId=` | List instances |
| GET | `/api/instances/:id` | One instance |
| POST | `/api/instances` | `{ workspaceId, kind, settings? }` |
| PATCH | `/api/instances/:id` | `{ settings }` |
| PATCH | `/api/instances/:id/profile` | `{ profile }` |