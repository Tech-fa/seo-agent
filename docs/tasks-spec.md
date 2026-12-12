# Task catalog (FR-TASK-01–03)

Tasks describe units of work an agent may choose during a pass. The global console screen lists every task for every kind; seed tasks come from packs on startup.

## Store collections

### `tasks`

| Field | Description |
|---|---|
| `id` | Stable id `{kind}.{slug}` (duplicates: `{id}-copy-n`) |
| `kind` | Agent kind id |
| `name` | Short label (required, non-empty when saved) |
| `group` | Optional grouping for filters |
| `instructions` | Markdown body (max 8,000 characters) |
| `doneLooksLike` | Optional acceptance notes |
| `allowedTools` | Tool names (pack tools are namespaced; platform: `store.read`, `profile.read`, `profile.write`) |
| `limits` | `cooldownHours`, `budgetKey`, `actionType`, `requiresData[]` |
| `enabled` | When false, the task is never eligible |
| `version` | Increments on each user edit |
| `seedVersion` | Pack seed revision (`0` for user-created tasks) |
| `editedByYou` | When true, pack seed upgrades skip this row |
| `unavailable` | True when any `allowedTools` entry is not registered for the kind |

### `task_versions`

Snapshots taken before each edit. Document id `{taskId}@v{version}`; fields `taskId`, `version`, `snapshot` (full task body).

## Seeding (FR-TASK-02)

On pack sync (`upsertSeedTasks` in `api/src/core/agents/seed-sync.ts`):

- Insert missing seed tasks enabled at `version` 1
- Skip rows with `editedByYou`
- Upgrade unedited rows when pack `seedVersion` increases (bumps `version`)

## HTTP API

| Method | Path | Notes |
|---|---|---|
| GET | `/api/tasks?kind=&group=` | List tasks |
| GET | `/api/tasks/:id` | One task |
| GET | `/api/tasks/kinds/:kindId/tools` | Tool picker options for a kind |
| POST | `/api/tasks` | Create (`kind`, `slug`, fields) |
| PATCH | `/api/tasks/:id` | Edit; archives previous version |
| POST | `/api/tasks/:id/duplicate` | Copy with `-copy-n` id suffix |
| POST | `/api/tasks/:id/enable` | Enable |
| POST | `/api/tasks/:id/disable` | Disable |

Validation failures return `TASK_VALIDATION_FAILED` with `issues[]`.

## Console (FR-UI-04 tasks)

`web/src/views/tasks/`: filter by kind and group, add (pick kind), edit, duplicate, enable/disable. Tasks for disabled kinds stay visible but are styled muted (D2).