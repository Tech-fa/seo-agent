# Agent platform: big picture

A private app on your laptop that runs AI agents on your own repos and folders. NestJS API and Vue 3 console in one repo (npm workspaces `api` and `web`), listening on 127.0.0.1 only. The repo is still called `seo-agent` because SEO is the first agent; the platform itself knows nothing about SEO.

## How it fits together

- **Workspace:** a folder or git repo you add by path.
- **Agent kind:** a pack in `api/src/agents/<kind>/` built only on the SDK (`api/src/core/sdk`), or a data-defined agent made in the console. A pack contributes a role prompt, tasks, tools, data summaries, guard rules, action types, budgets, change evaluators, a settings schema and views.
- **Instance:** an agent kind assigned to a workspace (for example SEO on the Foures repo). A workspace can have several.
- Each instance keeps an open Cursor agent session (`agent acp`), has a conversation with you, and runs a paced loop: the platform filters its tasks to eligible ones, the agent picks one from the data and does it with MCP tools, and the platform records the run. One writing pass per workspace at a time.
- The platform guards, builds, commits and pushes changes; the pack's evaluator judges them; losers are reverted. Risky actions wait in one approval queue. Outbound email goes through one contact ledger shared by all agents.

## Commitments

- **Core is job-agnostic.** If a rule only makes sense for one agent's job, it lives in that pack.
- **New agents are cheap.** A pack touches only its folder; a data-defined agent needs no code; the console has no per-pack code.
- **The platform owns the loop**, with cooldowns and budgets.
- **Safety on the diff, in code.** Agents cannot commit, push or force-push.
- **Measure and revert** through pack evaluators.
- **You approve the risky things.**

## Order of work

1. **E01 Foundation** (WI-3001 to WI-3003): layout with core and packs, store, workspaces.
2. **E02 Agent framework** (WI-3004 to WI-3010): pack SDK and registry with a test pack, instances, ACP sessions, tools, chat, agents screen, data-defined agents.
3. **E03 Loop and tasks** (WI-3011, WI-3012).
4. **E04 Platform capabilities** (WI-3013 to WI-3019): connections, browser, mail and ledger, git and guard, approvals, change tracking, views.
5. **E05 Console and operations** (WI-3020, WI-3021).
6. **E06 SEO agent** (WI-3022 to WI-3030): the first pack.
7. **E07 First run** (WI-3031): SEO on Foures beside a data-defined agent.

## Where things are

- Platform spec: `docs/platform-spec.md` (knowledge document "Platform specification")
- SEO agent spec: `docs/agents/seo/seo-spec.md` (knowledge document "SEO agent specification"); section 4 lists where it departs from the original brief
- How to write a pack: `docs/agents/README.md` (created by WI-3004)
- Backlog: `docs/work-items.json`
- Project skill: `.cursor/skills/seo-agent/SKILL.md` (created by the first ticket)
- App data (never in a repo): `~/.agent-platform`

## Words

- **Pack, SDK, instance, workspace, pass, eligible, guard, evaluator, approval queue, contact ledger, view:** see the glossary in `docs/platform-spec.md`.
