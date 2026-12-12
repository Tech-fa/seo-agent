# Agent session (WI-3006)

Implements platform spec §3.5 (FR-SES-01, FR-SES-02, FR-SES-05, FR-SES-06, FR-SES-07) and FR-GIT-04.

## Runtime

- One `agent acp` child per instance (`AGENT_BIN`, default `agent`, args `['acp']`).
- Working directory is the workspace `realPath`.
- Child environment is copied from the host with `APP_HOME` removed (D1).
- Sessions open lazily on `instance.created` via `AgentSessionService.scheduleInstanceSession` and stay open between prompts.

## Modules

| File | Role |
|------|------|
| `acp-client.ts` | JSON-RPC over stdio; `initialize`, `session/new`, `session/prompt`, `session/cancel`; handles `session/update` and `session/request_permission`. |
| `session-manager.ts` | Per-instance lifecycle, prompt transcript streaming, restart backoff. |
| `permission-policy.ts` | Allow workspace edits; deny git writes, outside paths, rm of tracked files; log decisions. |
| `transcript.service.ts` | `transcripts` collection entries per update (`instanceId`, `runId`, `recordedAt`). |
| `agent-session.service.ts` | Nest wiring, events, instance state `session_unstable`. |

## Restarts (D3)

Backoff delays: 10 s, 60 s, 300 s after failures. The fourth failure within 60 minutes sets the instance to `waiting` with `reason: session_unstable`. Interrupted passes emit `run.failed` with `session_exited`.

## Tests

- `session-manager.spec.ts` — AC-1, AC-3 with `api/test/fake-acp-agent.js`.
- `permission-policy.spec.ts` — AC-2.
- `transcript.spec.ts` — AC-4.

## Manual

- `api/scripts/acp-spike.ts` and `docs/acp-notes.md` — AC-5 checklist in `docs/verification/WI-3006.md`.