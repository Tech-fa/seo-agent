import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { AgentsService } from '../agents/agents.service';
import { ApprovalsService } from '../approvals/approvals.service';
import type { ChangeRevertDraft } from '../approvals/approval.types';
import { CHANGE_REVERT_ACTION_TYPE } from '../approvals/platform-action-types';
import { GitService } from '../git/git.service';
import type { WorkspaceGuardSettings } from '../git/guard/guard-settings';
import { toInstanceRecord } from '../instances/instance.mapper';
import { INSTANCES_COLLECTION } from '../instances/instance.types';
import type { TaskRecord } from '../tasks/task.types';
import { EventsService } from '../store/events.service';
import { StoreService } from '../store/store.service';
import type { StoreDocument } from '../store/store.types';
import { ViewsService } from '../views/views.service';
import { WORKSPACES_COLLECTION } from '../workspaces/workspace.types';
import { advanceChangeLifecycle, initialStateForCommit } from './change-lifecycle';
import {
  CHANGES_COLLECTION,
  changeLocksTargets,
  type ChangeRecord,
} from './change.types';
import {
  buildEvaluatorContext,
  resolveEvaluator,
  revertActionTypeForEvaluator,
} from './evaluator-runtime';
import type {
  CommittedChangeInput,
  GuardRefusalRecord,
  IChangesService,
  StoredChangeRecord,
} from './changes.service.interface';

function docToChange(doc: StoreDocument): ChangeRecord {
  return doc as unknown as ChangeRecord;
}

@Injectable()
export class ChangesService implements IChangesService {
  readonly moduleId = 'changes' as const;

  private readonly guardRefusals: GuardRefusalRecord[] = [];
  private readonly guardSettingsByWorkspace = new Map<
    string,
    WorkspaceGuardSettings
  >();
  private memoryChanges: StoredChangeRecord[] | null = null;
  private nowMs: () => number = () => Date.now();

  constructor(
    @Optional() private readonly store?: StoreService,
    @Optional() private readonly agents?: AgentsService,
    @Optional() private readonly events?: EventsService,
    @Optional() private readonly views?: ViewsService,
    @Optional() private readonly moduleRef?: ModuleRef,
  ) {}

  private resolveGit(): GitService | undefined {
    if (this.testGit) {
      return this.testGit;
    }
    if (this.moduleRef) {
      try {
        return this.moduleRef.get(GitService, { strict: false });
      } catch {
        return undefined;
      }
    }
    return undefined;
  }

  private resolveApprovals(): ApprovalsService | undefined {
    if (this.testApprovals) {
      return this.testApprovals;
    }
    if (this.moduleRef) {
      try {
        return this.moduleRef.get(ApprovalsService, { strict: false });
      } catch {
        return undefined;
      }
    }
    return undefined;
  }

  /** @internal unit tests without Nest */
  private testGit?: GitService;
  private testApprovals?: ApprovalsService;

  attachForTests(deps: {
    store?: StoreService;
    agents?: AgentsService;
    events?: EventsService;
    git?: GitService;
    approvals?: ApprovalsService;
    views?: ViewsService;
    nowMs?: () => number;
  }): void {
    Object.assign(this, deps);
    if (deps.git) {
      this.testGit = deps.git;
    }
    if (deps.approvals) {
      this.testApprovals = deps.approvals;
    }
    if (deps.nowMs) {
      this.nowMs = deps.nowMs;
    }
    if (!deps.store) {
      this.memoryChanges = [];
    }
  }

  private useStore(): boolean {
    return Boolean(this.store);
  }

  private persist(record: ChangeRecord): ChangeRecord {
    if (this.useStore()) {
      const doc = this.store!.put(
        CHANGES_COLLECTION,
        record as unknown as Record<string, unknown>,
      );
      return docToChange(doc);
    }
    const list = this.memoryChanges ?? [];
    const row = storedFromChange(record);
    const idx = list.findIndex((c) => c.changeId === record.id);
    if (idx >= 0) {
      list[idx] = row;
    } else {
      list.push(row);
    }
    this.memoryChanges = list;
    return record;
  }

  private load(id: string): ChangeRecord | null {
    if (this.useStore()) {
      const doc = this.store!.get(CHANGES_COLLECTION, id);
      return doc ? docToChange(doc) : null;
    }
    const row =
      this.memoryChanges?.find((c) => c.changeId === id) ?? null;
    if (!row) return null;
    return memoryToChange(row);
  }

  private listInWorkspace(workspaceId: string): ChangeRecord[] {
    if (this.useStore()) {
      return this.store!
        .find(CHANGES_COLLECTION, {
          workspaceId,
          sort: [{ path: 'recordedAt', direction: 'desc' }],
        })
        .map(docToChange);
    }
    return (this.memoryChanges ?? [])
      .filter((c) => c.workspaceId === workspaceId)
      .map(memoryToChange);
  }

  isTargetLockedForTask(workspaceId: string, task: TaskRecord): boolean {
    const taskTargets = task.limits?.targets ?? [];
    if (taskTargets.length === 0) {
      return false;
    }
    for (const change of this.listInWorkspace(workspaceId)) {
      if (!changeLocksTargets(change.state, change.pushed)) {
        continue;
      }
      for (const target of change.targets) {
        if (taskTargets.includes(target)) {
          return true;
        }
      }
    }
    return false;
  }

  async summarizeOpenChanges(workspaceId: string): Promise<string> {
    const open = this.listInWorkspace(workspaceId).filter((c) =>
      changeLocksTargets(c.state, c.pushed),
    );
    if (open.length === 0) {
      return 'No open changes.';
    }
    return open
      .map(
        (c) =>
          `- ${c.id} (${c.changeKind}) ${c.state}` +
          (c.targets.length ? ` targets: ${c.targets.join(', ')}` : ''),
      )
      .join('\n');
  }

  async onCommittedChange(
    input: CommittedChangeInput,
  ): Promise<StoredChangeRecord> {
    const agents = this.agents;
    if (!agents) {
      const recordedAt = new Date().toISOString();
      const fallback: StoredChangeRecord = {
        ...input,
        recordedAt,
      };
      this.memoryChanges = [...(this.memoryChanges ?? []), fallback];
      return fallback;
    }

    const nowIso = new Date(this.nowMs()).toISOString();
    const pushed = input.pushed !== false && !input.draftBranch;
    const { evaluator, fromPack } = resolveEvaluator(
      agents,
      input.kindId,
      input.changeKind,
    );
    const ctx = buildEvaluatorContext(this.store ?? ({} as StoreService), {
      id: input.changeId,
      workspaceId: input.workspaceId,
      instanceId: input.instanceId,
      kindId: input.kindId,
      changeKind: input.changeKind,
      files: input.files,
      targets: input.targets,
      commitSha: input.commitSha,
      message: input.message,
      draftBranch: input.draftBranch,
      pushed,
      state: 'draft',
      recordedAt: nowIso,
    });

    const baseline = fromPack ? await evaluator.baseline(ctx) : {};
    const initial = initialStateForCommit({
      pushed,
      useDefaultFastPath: pushed && !fromPack,
      nowIso,
    });

    let record: ChangeRecord = {
      id: input.changeId,
      workspaceId: input.workspaceId,
      instanceId: input.instanceId,
      kindId: input.kindId,
      changeKind: input.changeKind,
      files: input.files,
      targets: input.targets,
      commitSha: input.commitSha,
      message: input.message,
      draftBranch: input.draftBranch,
      pushed,
      baseline,
      recordedAt: nowIso,
      ...initial,
    };

    record = this.persist(record);

    if (fromPack && pushed && record.state !== 'complete') {
      const after = await this.runLifecycleForChange(record.id);
      if (after) {
        record = after;
      }
    }

    this.events?.record(
      { workspaceId: input.workspaceId, instanceId: input.instanceId },
      'change.created',
      { changeId: input.changeId, state: record.state },
    );

    return storedFromChange(record);
  }

  recordGuardRefusal(input: Omit<GuardRefusalRecord, 'recordedAt'>): void {
    this.guardRefusals.push({
      ...input,
      recordedAt: new Date().toISOString(),
    });
  }

  getWorkspaceGuardSettings(
    workspaceId: string,
  ): WorkspaceGuardSettings | undefined {
    return this.guardSettingsByWorkspace.get(workspaceId);
  }

  setWorkspaceGuardSettings(
    workspaceId: string,
    settings: WorkspaceGuardSettings,
  ): void {
    this.guardSettingsByWorkspace.set(workspaceId, settings);
  }

  listGuardRefusals(workspaceId: string): GuardRefusalRecord[] {
    return this.guardRefusals.filter((r) => r.workspaceId === workspaceId);
  }

  listChanges(workspaceId: string): StoredChangeRecord[] {
    return this.listInWorkspace(workspaceId).map(storedFromChange);
  }

  getChangeByCommit(
    workspaceId: string,
    commitSha: string,
  ): StoredChangeRecord | null {
    const match =
      this.listInWorkspace(workspaceId).find(
        (c) => c.commitSha === commitSha,
      ) ?? null;
    return match ? storedFromChange(match) : null;
  }

  listForInstance(instanceId: string, workspaceId: string): ChangeRecord[] {
    return this.listInWorkspace(workspaceId).filter(
      (c) => c.instanceId === instanceId,
    );
  }

  /** @internal */
  async runLifecycleForChange(changeId: string): Promise<ChangeRecord | null> {
    const agents = this.agents;
    if (!agents) {
      return null;
    }
    let record = this.load(changeId);
    if (!record) {
      return null;
    }
    const { evaluator } = resolveEvaluator(
      agents,
      record.kindId,
      record.changeKind,
    );
    const ctx = buildEvaluatorContext(
      this.store ?? ({} as StoreService),
      record,
    );
    const { record: advanced, verdictOutcome } = await advanceChangeLifecycle(
      record,
      evaluator,
      ctx,
      this.nowMs(),
    );
    record = this.persist(advanced);
    void verdictOutcome;

    if (record.state === 'complete' && record.verdict) {
      record = await this.applyVerdictSideEffects(record, evaluator);
    }

    return record;
  }

  /** @internal Run lifecycle for every in-progress change. */
  async runLifecyclePass(): Promise<void> {
    if (!this.agents) {
      return;
    }
    const active = this.listAllActive();
    for (const change of active) {
      await this.runLifecycleForChange(change.id);
    }
  }

  private listAllActive(): ChangeRecord[] {
    const states = ['pending_live', 'observing', 'verdict_pending'] as const;
    if (this.useStore()) {
      const out: ChangeRecord[] = [];
      for (const state of states) {
        out.push(
          ...this.store!
            .find(CHANGES_COLLECTION, {
              filters: [{ path: 'state', op: 'eq', value: state }],
            })
            .map(docToChange),
        );
      }
      return out;
    }
    return (this.memoryChanges ?? [])
      .map(memoryToChange)
      .filter((c) => states.includes(c.state as (typeof states)[number]));
  }

  private async applyVerdictSideEffects(
    record: ChangeRecord,
    evaluator: ReturnType<typeof resolveEvaluator>['evaluator'],
  ): Promise<ChangeRecord> {
    if (record.state !== 'complete' || !record.verdict) {
      return record;
    }

    if (record.evidence && this.views) {
      record = await this.createEvidenceView(record);
    }

    if (record.verdict === 'revert') {
      record = await this.handleRevertVerdict(record, evaluator);
    }

    return this.persist(record);
  }

  private async createEvidenceView(
    record: ChangeRecord,
  ): Promise<ChangeRecord> {
    if (!this.views || !this.store || record.evidenceViewId) {
      return record;
    }
    const doc = this.store.get(INSTANCES_COLLECTION, record.instanceId);
    if (!doc) {
      return record;
    }
    const instance = toInstanceRecord(doc);
    const viewId = `change-${record.id}`;
    const evidence = record.evidence!;
    const view = this.views.writeForInstance(instance, {
      id: viewId,
      title: `Change ${record.message}`,
      description: evidence.summary ?? 'Before and after evidence',
      widgets: [
        {
          type: 'beforeAfter',
          title: 'Evidence',
          options: {
            before: evidence.before ?? {},
            after: evidence.after ?? evidence,
          },
        },
      ],
    });
    return { ...record, evidenceViewId: view.id };
  }

  private async handleRevertVerdict(
    record: ChangeRecord,
    evaluator: ReturnType<typeof resolveEvaluator>['evaluator'],
  ): Promise<ChangeRecord> {
    const actionType = revertActionTypeForEvaluator(record.kindId, evaluator);

    const approvals = this.resolveApprovals();
    const mode =
      approvals?.resolveApprovalMode(record.instanceId, actionType) ??
      (actionType === CHANGE_REVERT_ACTION_TYPE ? 'auto' : 'approve');

    const workspace = this.store?.get(WORKSPACES_COLLECTION, record.workspaceId);
    if (!workspace) {
      return record;
    }

    const draft: ChangeRevertDraft = {
      changeId: record.id,
      commitSha: record.commitSha,
      workspacePath: String(workspace.realPath ?? workspace.path),
      publishBranch: String(workspace.publishBranch ?? 'main'),
      buildCommand: String(workspace.buildCommand ?? ''),
      originUrl: workspace.gitOrigin as string | null | undefined,
      kindId: record.kindId,
    };

    if (mode === 'approve' && approvals) {
      const approval = approvals.request({
        workspaceId: record.workspaceId,
        instanceId: record.instanceId,
        kindId: record.kindId,
        actionType,
        summary: `Revert change ${record.id}: ${record.message}`,
        draft,
      });
      return {
        ...record,
        state: 'revert_pending',
        revertApprovalId: approval.id,
      };
    }

    const git = this.resolveGit();
    if (git) {
      await git.revert({
        workspacePath: draft.workspacePath,
        publishBranch: draft.publishBranch,
        buildCommand: draft.buildCommand,
        originUrl: draft.originUrl,
        kindId: record.kindId,
        instanceId: record.instanceId,
        workspaceId: record.workspaceId,
        changeId: record.id,
        commitSha: record.commitSha,
      });
    }

    return record;
  }
}

function memoryToChange(row: StoredChangeRecord): ChangeRecord {
  const { changeId, recordedAt, ...rest } = row;
  return {
    id: changeId,
    recordedAt,
    pushed: rest.pushed ?? !rest.draftBranch,
    state: (rest.state as ChangeRecord['state']) ?? 'draft',
    ...rest,
  } as ChangeRecord;
}

function storedFromChange(record: ChangeRecord): StoredChangeRecord {
  const { id, ...rest } = record;
  return {
    changeId: id,
    ...rest,
  };
}