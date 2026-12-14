# Console: agents and instance settings (WI-3009)

## Agents screen (`/agents`)

- **FR-AGT-04:** Lists every registered agent kind (code packs today; data-defined in WI-3010) with name, id, description, version, workspace requirements, enabled flag, and validation problems for invalid packs.
- Toggling enabled calls `PATCH /api/agents/:kindId` with `{ "enabled": boolean }`. Invalid kinds cannot be enabled. Disabled kinds keep their instances but the loop skips passes when `enabled` is false.

## Workspace: add agent

- **FR-INS-01:** `Add agent` on a workspace opens a dialog listing kinds not already assigned on that workspace. Kinds the workspace cannot run (git/origin, missing connections, disabled or invalid kind) stay in the list but are disabled; the reason is shown.
- Creating an instance uses `POST /api/instances` with `{ workspaceId, kind, settings }` after the settings form is filled.

## SchemaForm

- **FR-INS-02:** `web/src/components/SchemaForm.vue` renders the pack `settingsSchema` subset: `string`, `number`, `integer`, `boolean`, `enum`, `object`, and arrays of those primitives. Uses `title`, `description`, `default`, `minimum`, and `maximum`. Client-side bounds checks block submit; the API still validates with ajv on create/patch.
- The same component edits instance settings on the instance view.

## API

| Method | Path | Body |
|--------|------|------|
| GET | `/api/agents` | Returns `{ kinds: [...] }` including `settingsSchema` when present |
| PATCH | `/api/agents/:kindId` | `{ enabled: boolean }` → updated kind summary |