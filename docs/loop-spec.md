# Loop (platform spec 3.8, FR-INS-04, FR-INS-06)

The **loop** module runs paced **passes** per agent instance: eligibility filtering, a choice prompt, one task per pass, and run records.

## Scheduler

- Tick every **30 s** (`LOOP_TICK_MS`).
- Starts a pass when the instance is **idle**, its kind is **enabled**, it is not **paused** or **waiting**, the workspace is **active**, the workspace **write lock** is free, the **pass interval** has elapsed since the last pass ended, and **active passes &lt; maxConcurrentPasses**.
- Default **maxConcurrentPasses**: 1 (`platform_config` document).
- Default **pass interval**: 30 minutes per instance (`instances.loop.passIntervalMinutes`).
- Interval is measured from **end** of the previous pass (D1).

## Pass lifecycle

1. Acquire workspace write lock for the run (D2).
2. **Discovery first pass** (FR-INS-04): when `instances.loop.pendingDiscovery` is true, run the kind's discovery task without `task.choose`.
3. If no eligible tasks → `no_op` without prompting (NFR-PACE-02).
4. Otherwise build the **choice prompt** (FR-LOOP-03) and allow only `task.choose`.
5. Agent calls **`task.choose`** `{ taskId, reason }` (FR-LOOP-04). Invalid choice → one retry → then `failed` / `invalid_choice`.
6. **Task phase**: allowlist = task `allowedTools` + `run.report`; send task instructions.
7. Pass ends on **`run.report`** or turn end. Outcomes: `done`, `waiting`, `needs_approval`, `no_op`, `failed`, `cancelled` (D4).
8. Release write lock; set instance **idle**; update `loop.lastPassEndedAt`.

## Eligibility (FR-LOOP-02, FR-LOOP-06)

Each task is checked for: enabled, tools available, cooldown, budget headroom, target not locked (`IChangesService.isTargetLockedForTask`), required pack data present (`limits.requiresData` → namespaced collection), and pack **`eligibilityRules`**.

## Prompt budget (D3)

Summary sections from platform providers (messages, approvals, changes, neighbours) then pack **`summaryProviders`**, total **12 000** characters, registration order, minimum slice per provider.

## Recovery (FR-LOOP-09)

On API start, instances stuck in `running` have their open run marked `failed` / `interrupted` and return to `idle` (`recoverInterruptedPasses`).

While the API stays up, a scheduler tick gap over **two minutes** (sleep) runs the same interruption path, rechecks ACP sessions, and the loop continues on the next ticks (`sleep-wake.ts`).

An error in a tick, while waking up, or in a pass is logged and shown in the console, and does not end the app. The next tick runs as usual, and an agent whose pass could not be started is tried again then.

## Code map

| Path | Role |
|---|---|
| `api/src/core/loop/loop.service.ts` | Scheduler, wiring, instance loop meta |
| `api/src/core/loop/eligibility.ts` | Task filters |
| `api/src/core/loop/prompt-builder.ts` | Choice prompt |
| `api/src/core/loop/pass-runner.ts` | Pass state machine |
| `api/src/core/loop/scheduler.ts` | Candidate selection |
| `api/src/core/tools/task.choose` | Built-in choice tool (`builtin-tools.ts`) |