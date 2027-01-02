# Git and guard

Implements platform spec §3.12 (FR-GIT-01–03, FR-GIT-05) and §3.13 (FR-SAFE-01–05). The agent never commits or pushes (FR-GIT-04 / WI-3006).

## Flow

1. **Preflight** (`GitService.preflight`): current branch equals `publishBranch`, clean tree, `git fetch` and `git merge --ff-only origin/<publishBranch>`. On failure the instance waits (`wrong_branch`, `dirty_tree`, `not_fast_forward`) and nothing is modified.
2. **Propose** (`git.propose` tool → `GitService.propose`): collect working tree diff, run platform + pack + workspace guard rules (fail-closed), restore tree on refusal and record `guard.refused`. Run `buildCommand` (10 min timeout). Commit only changed paths with message `<kindId>/<taskId>: <summary>` and trailer `Agent-Change: <changeId>`. Hook `ChangesService.onCommittedChange` (WI-3018). Push without force; one retry after `merge --ff-only`.
3. **Draft** (`draftApprovalId`): commit on local branch `agent/draft-<id>`, no push. `applyDraft` cherry-picks through the same guard and push flow.
4. **Revert** (`GitService.revert`): `git revert --no-edit`, guard (with `isRevert`), build, push. Conflicts → `revert --abort`, instance waits `revert_conflict`.

## Module layout

- `api/src/core/git/git.service.ts` — orchestration
- `api/src/core/git/preflight.ts`, `guard/`, `git-exec.ts` (child_process argument arrays only; no `--force`)
- `api/src/core/sdk/guard-rule.ts` — `GuardRule` SDK type (`inspect(diff, ctx) => refusals`)
- Pack rules use `PackGuardRule.check`; mandatory pack rules cannot be disabled (FR-SAFE-05)
- Workspace `guard` settings (extra path/content rules; disable list rejected for platform/mandatory rules) via `GitService.patchGuardSettings`

## Platform guard rules

| Id | Rule |
|---|---|
| `platform.paths-in-workspace` | Paths must resolve inside workspace |
| `platform.secrets` | `.env*`, `*.pem`, `*.key`, `id_rsa*`, `credentials*` |
| `platform.deletions` | Deletions ≤ pack evaluator `maxDeletions` for change kind (default 0) |
| `platform.git-metadata` | No `.git` config or hooks paths, in upper or lower case, named or not (see below) |
| `platform.lockfile-only` | No diff that touches only lockfiles |
| `platform.readable-diff` | The diff must show the whole change as text |

## Git settings and hooks

Git does not list files in `.git`, and changed settings can start a program in any git command. So `git-settings-watch.ts` compares files, without git:

- `AgentSessionService.prompt` keeps a copy before each prompt, in memory. Settings that the owner changes between two prompts are accepted.
- `GitService` compares before every git command, and again after the build. A change is put back and recorded as `guard.refused`. `propose` then refuses the whole change.
- At the end of the prompt a change is put back too, also when nothing was proposed.
- Two workspaces can share a repository, so each check also covers the other workspaces where an agent works.
- When the git folder itself was moved or replaced, no git command runs and no agent starts until a person puts it back.

Watched: `config`, `config.worktree`, `commondir` and `hooks/` of the repository, of a linked worktree and of its submodules, the folder of `core.hooksPath`, scripts that a hook links to, and a new `.git` between the workspace and the repository.

Not watched: settings outside the repository (`~/.gitconfig`), files that the settings include, and repositories that are created inside the workspace. The copy is lost when the app stops during a prompt.

## Reading the diff

`diff-collect.ts` makes every diff with fixed options (`PATCH_OPTIONS`), so git settings such as `color.ui`, `diff.context`, `diff.noprefix` or an external diff tool do not change what the guard reads. `platform.readable-diff` refuses the change when:

- a git command fails, or prints more than 10 MB;
- git shows a file as binary, or its text holds NUL bytes (a page marked `-diff` or saved as UTF-16). Images, fonts, PDF, audio and video are allowed, by file extension. SVG is text, so it is not in that list.

## Tests

- Unit: `preflight.spec.ts`, `guard.spec.ts`, `guard-rules.spec.ts`, `git-exec.spec.ts`, `diff-collect.spec.ts`, `git-settings-watch.spec.ts`, `api/src/agents/seo/guard/unreadable-diff.spec.ts`
- Integration: `api/test/git.int-spec.ts` (fixture bare origin under `api/test/fixtures/git/`)