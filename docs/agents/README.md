# Writing an agent pack

An **agent kind** is one folder under `api/src/agents/<kind>/` that exports a single pack object built with the pack SDK (`api/src/core/sdk`). The platform discovers those folders at startup, validates the pack, namespaces its contributions, and exposes them to the loop, tools, tasks, and console.

The contract test pack at `api/test/packs/test-pack/` exercises every contribution type. Use it as the reference when you add a new kind.

## Rules

- Import the platform **only** from `api/src/core/sdk` (enforced by ESLint), and never import another pack. Tests (`*.spec.ts`) may import any code.
- **Kind id** must match `^[a-z][a-z0-9-]{0,30}$` and match your folder name.
- Declare **`sdkVersion: 1`** (or rely on `defineAgentPack`, which defaults to the platform `SDK_VERSION`). A mismatch disables the pack with an error message; other packs still load.
- **Names** inside the pack are short local names. The registry prefixes them:
  - Tools and action types: `<kind>.<name>` (example: `hello.greet`)
  - Store collections for views: `<kind>_<name>` (example: `hello_items`)
- Seed **tasks** and **views** are upserted by `seedVersion`. If you edit a seeded task in the console, later pack upgrades will not overwrite your text.

## Step 1 — Create the folder

```text
api/src/agents/hello/
  index.ts
```

## Step 2 — Export the pack

```typescript
import { defineAgentPack } from '../../core/sdk';

export default defineAgentPack({
  sdkVersion: 1,
  manifest: {
    id: 'hello',
    name: 'Hello agent',
    version: '1.0.0',
    description: 'Says hello once per pass.',
    rolePrompt: 'You are a friendly helper that greets the workspace.',
    requires: {
      git: false,
      capabilities: ['store'],
    },
  },
  seedTasks: [
    {
      slug: 'greet',
      name: 'Say hello',
      instructions: 'Use the greet tool once.',
      seedVersion: 1,
      allowedTools: ['greet'],
    },
  ],
  tools: [
    {
      name: 'greet',
      description: 'Return a greeting.',
      inputSchema: {
        type: 'object',
        properties: { name: { type: 'string' } },
        required: ['name'],
      },
      readOnly: true,
      handler: async (_ctx, input) => ({ message: `Hello, ${input.name}!` }),
    },
  ],
});
```

Paths: from `api/src/agents/hello/index.ts`, import the SDK as `../../core/sdk`.

## Step 3 — Build and run

```bash
npm run build
npm run dev
```

On startup the registry loads `api/dist/agents/*/index.js`, validates each pack, syncs seed tasks into the `tasks` collection, and writes pack state to `agent_kinds`.

## Step 4 — Verify registration

```bash
curl -s http://127.0.0.1:3100/api/agents | jq
```

You should see your kind with `enabled: true`, the manifest fields, and an empty `problems` array.

## Contribution checklist (FR-AGT-02)

| Contribution | Pack field | Notes |
|---|---|---|
| Settings schema | `settingsSchema` | JSON Schema with defaults |
| Seed tasks | `seedTasks[]` | `slug`, `seedVersion`, instructions |
| Tools | `tools[]` | `inputSchema` required; `handler` function |
| Summary providers | `summaryProviders[]` | Pass prompt sections |
| Weekly summary | `weeklySummaryProvider` | `title` and `lines(ctx)`: the pack's part of the weekly email, from stored data |
| Guard rules | `guardRules[]` | Additive only (platform rules always apply) |
| Action types | `actionTypes[]` | `defaultApproval`: `auto` or `approve` |
| Budgets | `budgets[]` | `period`: `day` or `week` |
| Evaluators | `evaluators[]` | Change measurement hooks |
| Discovery task | `discoveryTask` | Slug of first pass task |
| Seed views | `seedViews[]` | Console JSON views |
| Viewable collections | `viewableCollections[]` | Store collections views may query |
| Jobs | `jobs[]` | Scheduled `run` hooks |
| Eligibility rules | `eligibilityRules[]` | Extra task filters |

See `api/test/packs/test-pack/index.ts` for a filled-in example of every row.

## Hello pack walkthrough (manual check)

Follow steps 1–4 above with kind id `hello`. After `curl`, confirm the hello kind appears. Record sign-off in `docs/verification/WI-3004.md`.

## SDK surface

- `defineAgentPack`, `SDK_VERSION`, and `AgentPack` types — `api/src/core/sdk/`
- Service interfaces packs may type against (store, events, git, mail, etc.) — re-exported from the same SDK entry

Platform code never imports pack folders directly; `api/src/load-agent-packs.ts` loads compiled packs at runtime.