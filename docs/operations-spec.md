# Operations (NFR-REL-03, platform spec 4.2)

macOS-only helpers so the platform keeps running across login, sleep and day-to-day use.

## LaunchAgent (start at login)

- **Install:** `npm run install-agent` (after `npm run build`). Writes `~/Library/LaunchAgents/<label>.plist`, bootstraps with `launchctl`, `KeepAlive` + `RunAtLoad`.
- **Uninstall:** `npm run uninstall-agent`.
- **Dry run:** `npx ts-node api/scripts/launchd.ts install --dry-run` prints the plist XML.
- **Label (D1):** `platform_config.launchAgentLabel`, default `local.agent-platform`. Override with `--label` or `LAUNCH_AGENT_LABEL`.
- **Program:** `node api/dist/main.js` with **WorkingDirectory** at the repo root; **APP_HOME** in environment (default `~/.agent-platform`).
- **Logs:** `$APP_HOME/logs/launchd.stdout.log` and `launchd.stderr.log` (app logs also rotate under `$APP_HOME/logs`).

Implementation: `api/scripts/launchd.ts`.

## Sleep wake

The loop scheduler ticks every 30 s. If the gap between ticks exceeds **two minutes** (same threshold as a stale write-lock heartbeat), the platform treats that as sleep wake:

1. Cancel prompts on active passes, mark open runs `failed` / `interrupted`, release write locks, return instances to `idle`.
2. `recoverInterruptedPasses` for any remaining `running` instances.
3. **Recheck sessions:** close and reschedule ACP sessions for non-archived instances.

Code: `api/src/core/loop/sleep-wake.ts`, wired from `LoopService`.

## Daily store backup

On each loop tick, if the last backup in `platform_config.lastStoreBackupAt` is older than 24 hours, copy `store.sqlite` to `$APP_HOME/backups/store-YYYY-MM-DD.sqlite.bak` and prune to **14** files (D2).

The copy is made synchronously, under a `.partial` name until it is complete. A failed backup is logged and shown in the console. It keeps the earlier backups, does not count as done, and is tried again after an hour.

Manual backup anytime: `npm run backup-store -w api`.

Code: `api/src/core/store/store-backup.ts`, `api/src/core/loop/backup-scheduler.ts`.