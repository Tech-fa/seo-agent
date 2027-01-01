# Agent session (WI-3006)

Implements platform spec §3.5 (FR-SES-01 through FR-SES-07) and FR-GIT-04. FR-SES-03 and FR-SES-04 (WI-3008): SSE stream, queued chat, conversation panel.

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
| `instance-stream-hub.ts` | Per-instance SSE buffer with monotonic event ids (Last-Event-ID resume). |
| `instance-stream.service.ts` | Publishes session updates, user messages, queue and state on the stream. |
| `stream.controller.ts` | `GET /api/instances/:id/stream`, `GET .../transcript`, `POST .../messages`. |
| `messages.service.ts` | Chat vs pass queue (max 20), optional `cancelPass` → `session/cancel` + `run.cancelled`. |

## Conversation API (WI-3008)

- **Stream:** `GET /api/instances/:id/stream` — `text/event-stream`; each event has `id`, `event`, and JSON `data` with a `type` field (`session_update`, `user_message`, `queue_changed`, `instance_state`). Reconnect with `Last-Event-ID` to receive only newer events (D1).
- **Transcript:** `GET /api/instances/:id/transcript` — stored `transcripts` rows plus the in-memory message queue.
- **Messages:** `POST /api/instances/:id/messages` body `{ text, cancelPass? }`. Idle → chat prompt immediately. Active pass → queue unless `cancelPass` cancels the run and sends at once. Queued messages are exposed for the next pass summary (WI-3012).
- **Console:** `web/src/components/ConversationPanel.vue` — sanitized markdown (DOMPurify), plans, collapsed tool calls, queue display.

## Restarts (D3)

Backoff delays: 10 s, 60 s, 300 s after failures. The fourth failure within 60 minutes sets the instance to `waiting` with `reason: session_unstable`. Interrupted passes emit `run.failed` with `session_exited`.

## Tests

- `session-manager.spec.ts` — AC-1, AC-3 with `api/test/fake-acp-agent.mjs`.
- `permission-policy.spec.ts` — AC-2.
- `transcript.spec.ts` — AC-4.

## Manual

- `api/scripts/acp-spike.ts` and `docs/acp-notes.md` — AC-5 checklist in `docs/verification/WI-3006.md`.