# Data-defined agents

Data-defined agent kinds live in the `agent_kinds` store collection (`source: data`) and register beside code packs at API startup.

## Document fields

- `id` / `kindId` — kind id (`/^[a-z][a-z0-9-]{0,30}$/`)
- `name`, `description`, `rolePrompt`
- `requires` — same shape as pack manifests (`git`, `connections`, `capabilities`)
- `budgets`, `actionTypes` — optional; namespaced when registered
- `settingsSchema` — optional JSON Schema (defaults to empty object)
- `enabled`, `version`, `problems`

Tasks are stored in the global `tasks` catalog with `kind` set to the kind id.

## Tools

Data-defined tasks may list only **shareable** tools: all platform tools (`store.read`, `profile.read`, `profile.write`, `git.propose`) and pack tools marked `shareable: true` in the pack definition.

## Export / import

`GET /api/agents/:kindId/export` returns JSON (`formatVersion`, kind fields, `tasks[]`).  
`POST /api/agents/import` accepts `{ bundle, id? }` and refuses duplicate ids.

## Defaults (WI-3010 decisions)

- No custom guard rules or evaluators; changes use the platform default evaluator (live at push, verdict `keep`).