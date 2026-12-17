# Console home and instance entry (FR-UI-01, FR-UI-02)

## Home (`GET /api/overview`)

Returns every non-archived workspace with its non-archived instances. Each instance card includes:

| Field | Source |
|---|---|
| `state` | Instance state machine (`running` includes `taskId`) |
| `lastPassEndedAt` | `instances.loop.lastPassEndedAt` |
| `nextPassAt` | Idle only: last pass end + `passIntervalMinutes` |
| `lastPass` | Latest `runs` row for the instance |
| `pendingApprovals` | `approvals` with `status: pending` |
| `openChanges` | `changes` not in terminal state `complete` |
| `headline` | Pack `headlineProvider.headline(ctx)` when registered |

Live updates: `GET /api/overview/stream` (SSE). Events: `overview_snapshot`, `instance_updated`.

## Instance activity

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/instances/:id/runs` | Pass list (outcome, task, reason, duration) |
| GET | `/api/instances/:id/runs/:runId` | Tool calls, commits, stored prompts |
| GET | `/api/instances/:id/changes` | Change state, verdict, evidence |

Runs store `choicePrompt` and `taskPrompt` when the pass executes.

## Pack SDK

`headlineProvider` on `AgentPack` returns `{ label, value, trend }` where `trend` is `up` | `down` | `flat`.

## Console routes

- `/` — Home (workspaces and instance cards)
- `/instances/:id` — Tabbed instance entry (conversation, runs, changes, profile, settings, views)

Global navigation (FR-UI-04): Home, Agents, Tasks, Approvals, Settings — shell links on every screen.