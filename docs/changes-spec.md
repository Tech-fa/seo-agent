# Change tracking (FR-CHG)

Platform module: `api/src/core/changes/`.

## Records

Every successful `git.propose` commit creates a document in collection `changes` with instance, `kindId`, `changeKind`, files, targets, commit SHA, state, optional baseline, observation window, verdict, and evidence.

States: `draft` (approval branch only), `pending_live`, `observing`, `verdict_pending`, `complete`, `stuck`, `revert_pending`.

## Evaluators

Packs register `evaluators[]` in the SDK (`api/src/core/sdk/evaluator.ts`). For each change kind the platform calls, in order:

1. `baseline` at creation  
2. `isLive` on an interval (default 15 minutes) until true or timeout (default 48 hours) → `stuck`  
3. `window` (re-evaluated while observing, until `window.endAt`; a window that is over no longer changes)  
4. `verdict` after `window.endAt` → `keep`, `revert`, or `inconclusive` with optional evidence  

Kinds without an evaluator for the proposed `changeKind` use the platform default: live at push, immediate `keep`.

## Locks

While a pushed change is not `complete`, any of its `targets` locks tasks on that workspace whose `limits.targets` include the same string (loop eligibility `target_locked`).

## Reverts

A `revert` verdict runs `GitService.revert` when the revert action type (`change.revert`, default mode `auto`) is `auto`. Mode `approve` enqueues an approval with a revert draft; execution uses the same git revert path.

## Lifecycle job

`ChangesLifecycleService` runs `ChangesService.runLifecyclePass()` every 15 minutes and once on API start (D1).

## Tools and prompts

- Builtin read-only tool `changes.list` for the current instance.  
- Summary provider `platform.changes` (open changes on the workspace).

## Views

Verdict evidence with `before` / `after` fields produces an instance view (`change-<changeId>`) with a `beforeAfter` widget (FR-CHG-05).