# ACP notes (Cursor CLI `agent acp`)

Captured during WI-3006 with the real Cursor CLI on macOS.

## Protocol version

- Client sends `initialize` with `params.protocolVersion` as a **number** (`1`). String values are rejected.
- Server responds with `result.protocolVersion: 1` and capability objects (`agentCapabilities`, optional `authMethods`).

## Transport

- JSON-RPC 2.0, one message per line on stdin/stdout (newline-delimited).
- Server may send notifications without `id` (for example `session/update`) while a `session/prompt` request is pending.

## session/new

- Required params: `cwd` (absolute or resolvable path), `mcpServers` (**array**, may be empty `[]`).
- Result includes `sessionId` (UUID string) plus mode/model metadata.

## session/prompt

- Params: `sessionId`, `prompt` as an array of content blocks, for example `[{ "type": "text", "text": "..." }]`.
- Result: `{ "stopReason": "end_turn" }` when the turn completes.
- During the turn, `session/update` notifications carry `params.update` objects such as `agent_message_chunk`, `agent_thought_chunk`, `session_info_update`.

## session/cancel

- Params: `sessionId`. Used to cancel an in-flight prompt (WI-3008 chat).

## session/request_permission

- Server → client requests (has `id`) with `params.toolCall` (`title`, `kind`, …) and `params.options` (`allow_once`, `reject_once`, …).
- Client responds with `result.selectedOptionId` set to one of the offered `optionId` values (for example `reject-once`).
- Execute tool titles are often backtick-wrapped shell commands, for example `` `git commit -m test` ``.

## mcpServers support

- `session/new` accepts `mcpServers: []` today; WI-3007 will pass MCP bridge entries (`name`, `command`, `args`, `env`).
- Spike run: empty array succeeds; non-empty shape not fully exercised until the tools bridge exists.

## Spike command

```bash
npx ts-node api/scripts/acp-spike.ts
```

Optional workspace directory argument; otherwise a temp git repo is created.