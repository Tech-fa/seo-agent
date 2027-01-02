import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { ulid } from 'ulid';
import { AgentsService } from '../agents/agents.service';
import { ChangesService } from '../changes/changes.service';
import { INSTANCES_COLLECTION } from '../instances/instance.types';
import type { PackReviewedClaim } from '../sdk/pack-types';
import { EventsService } from '../store/events.service';
import { StoreService } from '../store/store.service';
import { runWorkspaceBuild } from './build';
import {
  collectLatestCommitDiff,
  collectWorkingTreeDiff,
  mergeProposeTargets,
  PATCH_OPTIONS,
} from './diff-collect';
import { defaultGitExec, type GitExecFn } from './git-exec';
import { GitSettingsWatch } from './git-settings-watch';
import type {
  IGitService,
  PatchGuardSettingsInput,
} from './git.service.interface';
import type {
  PreflightInput,
  PreflightOutcome,
  DiffEntry,
  GuardRefusal,
  ProposeInput,
  ProposeOutcome,
  RevertInput,
  RevertOutcome,
} from './git.types';
import { GuardService } from './guard/guard.service';
import {
  applyGuardSettingsPatch,
  assertCanDisablePackRule,
} from './guard/guard-settings';
import { runPreflight } from './preflight';
import { restoreRefusedDiff } from './restore-diff';

@Injectable()
export class GitService implements IGitService {
  readonly moduleId = 'git' as const;

  private gitExec: GitExecFn = defaultGitExec;
  /** Every git command goes through here, because changed settings could start a program. */
  private readonly git: GitExecFn = async (cwd, args) => {
    this.settingsWatch.putBackAndRecord(cwd);
    return this.gitExec(cwd, args);
  };
  private readonly guard = new GuardService();
  private pushFailuresRemaining = 0;

  constructor(
    private readonly agents: AgentsService,
    @Inject(forwardRef(() => ChangesService))
    private readonly changes: ChangesService,
    private readonly events: EventsService,
    private readonly store: StoreService,
    private readonly settingsWatch: GitSettingsWatch,
  ) {}

  /** @internal tests */
  attachGitForTests(git: GitExecFn): void {
    this.gitExec = git;
  }

  /** @internal integration tests: fail push N times then succeed */
  setPushFailuresBeforeSuccess(count: number): void {
    this.pushFailuresRemaining = count;
  }

  private async restoreRefused(workspacePath: string, entries: DiffEntry[]): Promise<void> {
    await restoreRefusedDiff(this.git, workspacePath, entries);
    // That removes every hook the agent named, also one that was there before.
    this.settingsWatch.putBack(workspacePath);
  }

  private async refuseProposal(
    input: ProposeInput,
    entries: DiffEntry[],
    refusal: GuardRefusal,
  ): Promise<ProposeOutcome> {
    await this.restoreRefused(input.workspacePath, entries);
    const { workspaceId, instanceId, changeKind } = input;
    const { ruleId, message } = refusal;
    this.events.record({ workspaceId, instanceId }, 'guard.refused', { ruleId, message, changeKind });
    this.changes.recordGuardRefusal({ workspaceId, instanceId, ruleId, message });
    return { ok: false, refusal };
  }

  async preflight(input: PreflightInput): Promise<PreflightOutcome> {
    return runPreflight(this.git, input);
  }

  patchGuardSettings(input: PatchGuardSettingsInput) {
    if (input.patch.disabledRules) {
      for (const ruleId of input.patch.disabledRules) {
        if (input.mandatoryPackRuleIds?.includes(ruleId)) {
          const block = assertCanDisablePackRule(ruleId, true);
          if (block) return block;
        }
      }
    }
    return applyGuardSettingsPatch(input.current, input.patch);
  }

  private buildPackGuardContext(
    input: Pick<ProposeInput, 'instanceId' | 'kindId'> & {
      runId?: string;
      changeKind?: string;
      targets?: string[];
      claims?: ProposeInput['claims'];
    },
    entries: DiffEntry[],
  ) {
    const doc = this.store.get(INSTANCES_COLLECTION, input.instanceId);
    const profile = doc?.profile as
      | Record<string, { value?: unknown }>
      | undefined;
    let guardSupplement: Record<string, unknown> | undefined;
    if (input.kindId === 'seo') {
      guardSupplement = {
        searchData: { store: this.store, instanceId: input.instanceId },
        // Functions, because few changes need these many documents.
        siteContactDetails: () =>
          this.store
            .find('seo_pages', {
              filters: [{ path: 'instanceId', op: 'eq', value: input.instanceId }],
              limit: 5000,
            })
            .map(({ business, jsonLd }) => ({ business, jsonLd })),
        ownerMessages: () => [
          ...this.store
            .find('transcripts', {
              filters: [
                { path: 'instanceId', op: 'eq', value: input.instanceId },
                { path: 'update.sessionUpdate', op: 'eq', value: 'user_message' },
              ],
              limit: 5000,
            })
            .map((doc) => (doc.update as { content?: { text?: string } }).content?.text ?? ''),
          // Only the answer: the question is the agent's own text.
          ...this.store
            .find('seo_newpage_answers', {
              filters: [{ path: 'instanceId', op: 'eq', value: input.instanceId }],
              limit: 5000,
            })
            .map((doc) => String(doc.answer ?? '')),
        ],
      };
      if (input.runId) {
        guardSupplement.newPageProof = this.store.find('seo_newpage_proof', {
          filters: [
            { path: 'instanceId', op: 'eq', value: input.instanceId },
            { path: 'runId', op: 'eq', value: input.runId },
          ],
        });
      }
    }
    if (input.runId) {
      const run = this.store.get('runs', input.runId) as
        | { toolCalls?: unknown[] }
        | null;
      guardSupplement = {
        ...guardSupplement,
        runId: input.runId,
        runToolCalls: run?.toolCalls ?? [],
        proposeChangeKind: input.changeKind,
        proposeTargets: input.targets,
        proposeClaims: input.claims ?? [],
      };
    }
    return { entries, instanceProfile: profile, guardSupplement };
  }

  private async reviewClaims(
    input: ProposeInput,
    workspacePath: string,
    diff: string,
    packGuard: ReturnType<GitService['buildPackGuardContext']>,
  ): Promise<PackReviewedClaim[] | null> {
    const review = this.agents.getClaimReviewer(input.kindId);
    if (!review) {
      return null;
    }
    const previousSources: Record<string, string> = {};
    for (const entry of packGuard.entries) {
      if (entry.change === 'added') {
        continue;
      }
      const before = entry.previousPath ?? entry.path;
      const content = await this.readCommittedFile(workspacePath, before);
      if (content !== null) {
        previousSources[before] = content;
        previousSources[entry.path] = content;
      }
    }
    const tracked = await this.git(workspacePath, ['ls-files', '-z']);
    return review({
      workspacePath,
      diff,
      ...packGuard,
      guardSupplement: {
        ...packGuard.guardSupplement,
        previousSources,
        trackedPaths: tracked.stdout.split('\0').filter(Boolean),
      },
    });
  }

  private deletionAllowance(kindId: string, changeKind: string): number {
    const evaluators = this.agents.getEvaluators(kindId);
    const match = evaluators.find(
      (e) => e.changeKind === changeKind || e.namespacedChangeKind === changeKind,
    );
    return match?.maxDeletions ?? 0;
  }

  async propose(input: ProposeInput): Promise<ProposeOutcome> {
    const { workspacePath, publishBranch } = input;
    const settingsRefusal = this.settingsWatch.putBack(workspacePath);
    const { entries, unifiedDiff, diffProblem } = await collectWorkingTreeDiff(
      this.git,
      workspacePath,
    );
    const changedCount = entries.length;
    mergeProposeTargets(workspacePath, entries, input.targets);
    if (settingsRefusal) return this.refuseProposal(input, entries, settingsRefusal);

    if (entries.length === 0 && diffProblem === null) {
      return { ok: false, detail: 'no changes' };
    }

    const packRules = this.agents.getGuardRules(input.kindId);
    const guardSettings = this.changes.getWorkspaceGuardSettings(
      input.workspaceId,
    );

    const packGuard = this.buildPackGuardContext(input, entries);
    if (packGuard.guardSupplement) {
      // Listed as added by mergeProposeTargets, but only named by the agent.
      packGuard.guardSupplement.unchangedPaths = entries
        .slice(changedCount)
        .map((entry) => entry.path);
    }

    let refusal: GuardRefusal | null;
    try {
      refusal = await this.guard.runGuard({
        workspacePath,
        changeKind: input.changeKind,
        entries,
        unifiedDiff,
        diffProblem,
        isRevert: input.isRevert ?? false,
        deletionAllowance: this.deletionAllowance(input.kindId, input.changeKind),
        packRules,
        guardSettings,
        packGuard,
      });
    } catch (error: unknown) {
      await this.restoreRefused(workspacePath, entries);
      return {
        ok: false,
        detail: error instanceof Error ? error.message : 'guard failed',
      };
    }

    if (refusal) return this.refuseProposal(input, entries, refusal);

    try {
      await runWorkspaceBuild(workspacePath, input.buildCommand);
    } catch (error: unknown) {
      await this.restoreRefused(workspacePath, entries);
      return {
        ok: false,
        detail: error instanceof Error ? error.message : 'build failed',
      };
    }
    // The build runs code that the agent may have changed.
    const buildRefusal = this.settingsWatch.putBack(workspacePath);
    if (buildRefusal) return this.refuseProposal(input, entries, buildRefusal);

    let claims: PackReviewedClaim[] | null;
    try {
      claims = await this.reviewClaims(input, workspacePath, unifiedDiff, packGuard);
    } catch (error: unknown) {
      await this.restoreRefused(workspacePath, entries);
      return {
        ok: false,
        detail: error instanceof Error ? error.message : 'claim review failed',
      };
    }
    // The owner sees every reviewed change, even when changes need no approval.
    const draftApprovalId = input.draftApprovalId ?? (claims ? ulid() : undefined);

    const changeId = ulid();
    const paths = [...new Set(entries.map((e) => e.path))];
    const subject = `${input.kindId}/${input.taskId}: ${input.summary}`;
    const message = `${subject}\n\nAgent-Change: ${changeId}`;

    let commitSha: string;
    const draftBranch = draftApprovalId
      ? `agent/draft-${draftApprovalId}`
      : undefined;

    try {
      if (draftBranch) {
        await this.git(workspacePath, ['checkout', '-B', draftBranch]);
      }
      await this.git(workspacePath, ['add', '--', ...paths]);
      const commit = await this.git(workspacePath, ['commit', '-m', message]);
      const sha = await this.git(workspacePath, ['rev-parse', 'HEAD']);
      commitSha = sha.stdout.trim();
      void commit;
      if (draftBranch) {
        await this.git(workspacePath, ['checkout', publishBranch]);
        await this.changes.onCommittedChange({
          changeId,
          instanceId: input.instanceId,
          workspaceId: input.workspaceId,
          kindId: input.kindId,
          changeKind: input.changeKind,
          files: paths,
          targets: input.targets,
          commitSha,
          message: subject,
          draftBranch,
          pushed: false,
        });
        return {
          ok: true,
          changeId,
          commitSha,
          pushed: false,
          draftBranch,
          draftApprovalId,
          ...(claims ? { claims } : {}),
        };
      }
    } catch (error: unknown) {
      await this.restoreRefused(workspacePath, entries);
      return {
        ok: false,
        detail: error instanceof Error ? error.message : 'commit failed',
      };
    }

    const pushResult = await this.pushWithRetry(
      workspacePath,
      publishBranch,
      input.originUrl,
    );
    if (!pushResult.ok) {
      return {
        ok: false,
        waiting: 'push_rejected',
        detail: pushResult.detail,
      };
    }

    await this.changes.onCommittedChange({
      changeId,
      instanceId: input.instanceId,
      workspaceId: input.workspaceId,
      kindId: input.kindId,
      changeKind: input.changeKind,
      files: paths,
      targets: input.targets,
      commitSha,
      message: subject,
    });

    this.events.record(
      { workspaceId: input.workspaceId, instanceId: input.instanceId },
      'git.committed',
      { changeId, commitSha, files: paths },
    );

    return { ok: true, changeId, commitSha, pushed: true };
  }

  async diffBetweenRefs(
    workspacePath: string,
    baseRef: string,
    headRef: string,
  ): Promise<string> {
    const diff = await this.git(workspacePath, [
      'diff',
      ...PATCH_OPTIONS,
      `${baseRef}...${headRef}`,
    ]);
    return diff.stdout;
  }

  async readCommittedFile(
    workspacePath: string,
    path: string,
  ): Promise<string | null> {
    const relative = path.replace(/^\.\//, '').replace(/\\/g, '/');
    try {
      const file = await this.git(workspacePath, ['show', `HEAD:./${relative}`]);
      return file.stdout;
    } catch {
      return null;
    }
  }

  async deleteDraftBranch(
    workspacePath: string,
    publishBranch: string,
    draftBranch: string,
  ): Promise<void> {
    await this.git(workspacePath, ['checkout', publishBranch]);
    try {
      await this.git(workspacePath, ['branch', '-D', draftBranch]);
    } catch {
      // branch may already be gone
    }
  }

  async applyApprovedRepoDraft(
    input: ProposeInput & { draftBranch: string },
  ): Promise<ProposeOutcome> {
    const { workspacePath, publishBranch, draftBranch } = input;
    await this.git(workspacePath, ['checkout', publishBranch]);
    try {
      await this.git(workspacePath, ['cherry-pick', draftBranch]);
    } catch {
      try {
        await this.git(workspacePath, ['cherry-pick', '--abort']);
      } catch {
        // ignore
      }
      return { ok: false, detail: 'cherry-pick failed' };
    }

    const picked = await collectLatestCommitDiff(this.git, workspacePath);
    const packRules = this.agents.getGuardRules(input.kindId);
    const guardSettings = this.changes.getWorkspaceGuardSettings(
      input.workspaceId,
    );
    const packGuard = this.buildPackGuardContext(input, picked.entries);
    const refusal = await this.guard.runGuard({
      workspacePath,
      changeKind: input.changeKind,
      entries: picked.entries,
      unifiedDiff: picked.unifiedDiff,
      diffProblem: picked.diffProblem,
      isRevert: false,
      deletionAllowance: this.deletionAllowance(input.kindId, input.changeKind),
      packRules,
      guardSettings,
      packGuard,
    });
    if (refusal) {
      try {
        await this.git(workspacePath, ['reset', '--hard', 'HEAD~1']);
      } catch {
        // ignore
      }
      await this.deleteDraftBranch(workspacePath, publishBranch, draftBranch);
      await this.restoreRefused(workspacePath, picked.entries);
      this.events.record(
        { workspaceId: input.workspaceId, instanceId: input.instanceId },
        'guard.refused',
        {
          ruleId: refusal.ruleId,
          message: refusal.message,
          changeKind: input.changeKind,
        },
      );
      return { ok: false, refusal };
    }

    try {
      await runWorkspaceBuild(workspacePath, input.buildCommand);
    } catch (error: unknown) {
      try {
        await this.git(workspacePath, ['reset', '--hard', 'HEAD~1']);
      } catch {
        // ignore
      }
      return {
        ok: false,
        detail: error instanceof Error ? error.message : 'build failed',
      };
    }

    const changeId = ulid();
    const sha = await this.git(workspacePath, ['rev-parse', 'HEAD']);
    const commitSha = sha.stdout.trim();

    const pushResult = await this.pushWithRetry(
      workspacePath,
      publishBranch,
      input.originUrl,
    );
    if (!pushResult.ok) {
      return { ok: false, waiting: 'push_rejected', detail: pushResult.detail };
    }

    await this.git(workspacePath, ['branch', '-D', draftBranch]);

    await this.changes.onCommittedChange({
      changeId,
      instanceId: input.instanceId,
      workspaceId: input.workspaceId,
      kindId: input.kindId,
      changeKind: input.changeKind,
      files: [],
      targets: input.targets,
      commitSha,
      message: input.summary,
    });

    return { ok: true, changeId, commitSha, pushed: true };
  }

  async applyDraft(
    input: ProposeInput & { draftBranch: string },
  ): Promise<ProposeOutcome> {
    const { workspacePath, publishBranch, draftBranch } = input;
    await this.git(workspacePath, ['checkout', publishBranch]);
    try {
      await this.git(workspacePath, ['cherry-pick', draftBranch]);
    } catch {
      try {
        await this.git(workspacePath, ['cherry-pick', '--abort']);
      } catch {
        // ignore
      }
      return { ok: false, detail: 'cherry-pick failed' };
    }

    const changeId = ulid();
    const sha = await this.git(workspacePath, ['rev-parse', 'HEAD']);
    const commitSha = sha.stdout.trim();

    const pushResult = await this.pushWithRetry(
      workspacePath,
      publishBranch,
      input.originUrl,
    );
    if (!pushResult.ok) {
      return { ok: false, waiting: 'push_rejected', detail: pushResult.detail };
    }

    await this.git(workspacePath, ['branch', '-D', draftBranch]);

    await this.changes.onCommittedChange({
      changeId,
      instanceId: input.instanceId,
      workspaceId: input.workspaceId,
      kindId: input.kindId,
      changeKind: input.changeKind,
      files: [],
      targets: input.targets,
      commitSha,
      message: input.summary,
    });

    return { ok: true, changeId, commitSha, pushed: true };
  }

  async revert(input: RevertInput): Promise<RevertOutcome> {
    const { workspacePath, publishBranch, commitSha } = input;

    try {
      await this.git(workspacePath, ['revert', '--no-edit', commitSha]);
    } catch {
      try {
        await this.git(workspacePath, ['revert', '--abort']);
      } catch {
        // ignore
      }
      try {
        const status = await this.git(workspacePath, ['status', '--porcelain']);
        if (status.stdout.trim()) {
          await this.restoreRefused(
            workspacePath,
            await collectWorkingTreeDiff(this.git, workspacePath).then(
              (d) => d.entries,
            ),
          );
        }
      } catch {
        // ignore
      }
      return { ok: false, waiting: 'revert_conflict' };
    }

    const reverted = await collectWorkingTreeDiff(this.git, workspacePath);
    const packGuard = this.buildPackGuardContext(input, reverted.entries);
    const refusal = await this.guard.runGuard({
      workspacePath,
      changeKind: 'revert',
      entries: reverted.entries,
      unifiedDiff: reverted.unifiedDiff,
      diffProblem: reverted.diffProblem,
      isRevert: true,
      deletionAllowance: Number.MAX_SAFE_INTEGER,
      packRules: this.agents.getGuardRules(input.kindId),
      guardSettings: this.changes.getWorkspaceGuardSettings(input.workspaceId),
      packGuard,
    });
    if (refusal) {
      try {
        await this.git(workspacePath, ['reset', '--hard', 'HEAD~1']);
      } catch {
        // ignore
      }
      return { ok: false, waiting: 'revert_conflict', detail: refusal.message };
    }

    try {
      await runWorkspaceBuild(workspacePath, input.buildCommand);
    } catch (error: unknown) {
      try {
        await this.git(workspacePath, ['reset', '--hard', 'HEAD~1']);
      } catch {
        // ignore
      }
      return {
        ok: false,
        waiting: 'revert_conflict',
        detail: error instanceof Error ? error.message : 'build failed',
      };
    }

    const pushResult = await this.pushWithRetry(
      workspacePath,
      publishBranch,
      input.originUrl,
    );
    if (!pushResult.ok) {
      return { ok: false, waiting: 'push_rejected', detail: pushResult.detail };
    }

    const sha = await this.git(workspacePath, ['rev-parse', 'HEAD']);
    this.events.record(
      { workspaceId: input.workspaceId, instanceId: input.instanceId },
      'git.reverted',
      { changeId: input.changeId, revertedSha: commitSha, revertCommitSha: sha.stdout.trim() },
    );

    return { ok: true, revertCommitSha: sha.stdout.trim(), pushed: true };
  }

  private async pushWithRetry(
    workspacePath: string,
    publishBranch: string,
    _originUrl?: string | null,
  ): Promise<{ ok: true } | { ok: false; detail?: string }> {
    const attemptPush = async (): Promise<{ ok: boolean; detail?: string }> => {
      if (this.pushFailuresRemaining > 0) {
        this.pushFailuresRemaining -= 1;
        return { ok: false, detail: 'simulated push rejection' };
      }
      try {
        await this.git(workspacePath, [
          'push',
          'origin',
          `HEAD:${publishBranch}`,
        ]);
        return { ok: true };
      } catch (error: unknown) {
        const detail =
          error instanceof Error ? error.message : 'push failed';
        return { ok: false, detail };
      }
    };

    const first = await attemptPush();
    if (first.ok) return { ok: true };

    try {
      await this.git(workspacePath, ['fetch', 'origin']);
      await this.git(workspacePath, [
        'merge',
        '--ff-only',
        `origin/${publishBranch}`,
      ]);
    } catch (error: unknown) {
      return {
        ok: false,
        detail: error instanceof Error ? error.message : 'ff pull failed',
      };
    }

    const second = await attemptPush();
    if (second.ok) return { ok: true };

    return { ok: false, detail: second.detail };
  }
}