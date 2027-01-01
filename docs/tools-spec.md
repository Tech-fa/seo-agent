# Tools (WI-3007)

Implements platform spec §3.6 (FR-TOOL-01 to FR-TOOL-04), FR-SES-02, and NFR-SEC-03.

## Layout

| File | Role |
|------|------|
| `tool-registry.ts` | Platform + pack tools; pass/chat allowlists |
| `tools.service.ts` | Tokens, turn state, call recording |
| `mcp-bridge.ts` | MCP stdio server forwarding to HTTP on 127.0.0.1 |
| `scoped-store.ts` | Instance-scoped pack collection access |
| `redactor.ts` | Secret and URL userinfo redaction |
| `builtin-tools.ts` | `store.read`, `profile.read`, `profile.write`, `run.report` |

## Session bridge

`agent acp` receives `mcpServers` with name `agent-platform`, spawning `mcp-bridge` with `AGENT_PLATFORM_API_BASE` and `AGENT_PLATFORM_TOOL_TOKEN`. Token rotates when the ACP client reconnects.

## Platform services for pack tools

A pack tool cannot write platform collections. `PackToolContext.services` offers:

- `browser`
- `readCommittedFile`: a workspace file as last committed, or null. Uncommitted edits do not show.
- `requestApproval`: queues one of the pack's declared action types for this instance, also when its mode is `auto`, and ends the pass as `needs_approval`.
- `checkOutboundMail`: throws when the platform would refuse to send this email.

## Allowlists

- **Pass:** task `allowedTools` plus `run.report`
- **Chat:** read-only tools only
- **Idle:** all calls refused (`tool_not_allowed`)

## Tests

- `api/test/tools-bridge.spec.ts` — AC-1
- `tool-registry.spec.ts` — AC-2
- `tool-context.spec.ts` — AC-3
- `redactor.spec.ts`, `tools.controller.spec.ts` — AC-4