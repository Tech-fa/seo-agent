import { forwardRef, Inject, Injectable, Optional } from '@nestjs/common';
import { ulid } from 'ulid';
import { AgentsService } from '../agents/agents.service';
import { GitService } from '../git/git.service';
import { toInstanceRecord } from '../instances/instance.mapper';
import { INSTANCES_COLLECTION } from '../instances/instance.types';
import { MailService } from '../mail/mail.service';
import type { OutboundMailDraft } from '../mail/mail.service.interface';
import { EventsService } from '../store/events.service';
import { StoreService } from '../store/store.service';
import { OverviewService } from '../instances/overview.service';
import { BrowserService } from '../browser/browser.service';
import { InstancesService } from '../instances/instances.service';
import { summarizeApprovalFeedback } from './approval-summary';
import { executeApproval } from './approval-executor';
import {
  APPROVALS_COLLECTION,
  APPROVAL_TTL_DAYS,
  type ApprovalRecord,
  type RepoChangeDraft,
} from './approval.types';
import type {
  IApprovalsService,
  RequestApprovalInput,
} from './approvals.service.interface';
import {
  PLATFORM_ACTION_TYPES,
  REPO_CHANGE_ACTION_TYPE,
} from './platform-action-types';

@Injectable()
export class ApprovalsService implements IApprovalsService {
  readonly moduleId = 'approvals' as const;

  constructor(
    private readonly store: StoreService,
    private readonly events: EventsService,
    private readonly agents: AgentsService,
    @Inject(forwardRef(() => MailService))
    private readonly mail: MailService,
    @Inject(forwardRef(() => GitService))
    private readonly git: GitService,
    @Optional()
    @Inject(forwardRef(() => OverviewService))
    private readonly overview?: OverviewService,
    @Optional()
    @Inject(forwardRef(() => BrowserService))
    private readonly browser?: BrowserService,
    @Optional()
    @Inject(forwardRef(() => InstancesService))
    private readonly instances?: InstancesService,
  ) {}

  resolveApprovalMode(instanceId: string, actionType: string): 'auto' | 'approve' {
    const doc = this.store.get(INSTANCES_COLLECTION, instanceId);
    const instance = doc ? toInstanceRecord(doc) : null;
    const overrides =
      (instance?.settings?.approvalModes as Record<
        string,
        'auto' | 'approve'
      > | undefined) ?? {};
    if (overrides[actionType]) {
      return overrides[actionType];
    }
    const platform = PLATFORM_ACTION_TYPES.find((row) => row.id === actionType);
    if (platform) {
      return platform.defaultApproval;
    }
    if (instance) {
      for (const action of this.agents.getActionTypes(instance.kindId)) {
        if (action.namespacedId === actionType) {
          return action.defaultApproval;
        }
      }
    }
    return 'approve';
  }

  request(input: RequestApprovalInput): ApprovalRecord {
    this.expireStale();
    const expiresAt = new Date(
      Date.now() + APPROVAL_TTL_DAYS * 24 * 60 * 60 * 1000,
    ).toISOString();
    const doc = this.store.put(APPROVALS_COLLECTION, {
      id: input.id ?? ulid(),
      workspaceId: input.workspaceId,
      instanceId: input.instanceId,
      kindId: input.kindId,
      actionType: input.actionType,
      summary: input.summary,
      draft: input.draft,
      status: 'pending',
      expiresAt,
    });
    this.events.record(
      {
        workspaceId: input.workspaceId,
        instanceId: input.instanceId,
      },
      'approval.requested',
      { approvalId: doc.id, actionType: input.actionType },
    );
    void this.overview?.notifyInstanceChanged(input.instanceId);
    return doc as unknown as ApprovalRecord;
  }

  get(id: string): ApprovalRecord | null {
    const doc = this.store.get(APPROVALS_COLLECTION, id);
    return doc ? (doc as unknown as ApprovalRecord) : null;
  }

  listPending(): ApprovalRecord[] {
    this.expireStale();
    return this.store
      .find(APPROVALS_COLLECTION, {
        filters: [{ path: 'status', op: 'eq', value: 'pending' }],
        sort: [{ path: 'createdAt', direction: 'asc' }],
      })
      .map((row) => row as unknown as ApprovalRecord);
  }

  listRecentFeedback(instanceId: string): ApprovalRecord[] {
    const cutoff = new Date(
      Date.now() - APPROVAL_TTL_DAYS * 24 * 60 * 60 * 1000,
    ).toISOString();
    return this.store
      .find(APPROVALS_COLLECTION, {
        instanceId,
        filters: [
          { path: 'updatedAt', op: 'gte', value: cutoff },
        ],
      })
      .map((row) => row as unknown as ApprovalRecord)
      .filter((row) => row.status === 'rejected' || row.status === 'failed');
  }

  summarizeFeedbackForPrompt(instanceId: string): string {
    return summarizeApprovalFeedback(this.listRecentFeedback(instanceId));
  }

  async approve(
    id: string,
    draftPatch?: Partial<OutboundMailDraft>,
  ): Promise<ApprovalRecord> {
    const current = this.get(id);
    if (!current || current.status !== 'pending') {
      throw new Error('Approval is not pending');
    }
    const draft =
      draftPatch != null
        ? ({ ...current.draft, ...draftPatch } as ApprovalRecord['draft'])
        : current.draft;
    const doc = this.store.patch(APPROVALS_COLLECTION, id, {
      draft,
      status: 'approved',
    });
    this.events.record(
      {
        workspaceId: current.workspaceId,
        instanceId: current.instanceId,
      },
      'approval.approved',
      { approvalId: id },
    );
    void this.overview?.notifyInstanceChanged(current.instanceId);
    return doc as unknown as ApprovalRecord;
  }

  async reject(id: string, note: string): Promise<ApprovalRecord> {
    const current = this.get(id);
    if (!current || current.status !== 'pending') {
      throw new Error('Approval is not pending');
    }
    await this.cleanupRepoDraft(current);
    const doc = this.store.patch(APPROVALS_COLLECTION, id, {
      status: 'rejected',
      rejectionNote: note,
    });
    this.events.record(
      {
        workspaceId: current.workspaceId,
        instanceId: current.instanceId,
      },
      'approval.rejected',
      { approvalId: id },
    );
    void this.overview?.notifyInstanceChanged(current.instanceId);
    return doc as unknown as ApprovalRecord;
  }

  async executeApprovedForInstance(
    instanceId: string,
  ): Promise<ApprovalRecord[]> {
    const rows = this.store.find(APPROVALS_COLLECTION, {
      instanceId,
      filters: [{ path: 'status', op: 'eq', value: 'approved' }],
      sort: [{ path: 'createdAt', direction: 'asc' }],
    });
    const executed: ApprovalRecord[] = [];
    for (const row of rows) {
      const approval = row as unknown as ApprovalRecord;
      const result = await executeApproval(approval, {
        agents: this.agents,
        git: this.git,
        mail: this.mail,
        store: this.store,
        browser: this.browser,
        instances: this.instances,
      });
      const doc = this.store.patch(APPROVALS_COLLECTION, approval.id, {
        ...result.patch,
      });
      const updated = doc as unknown as ApprovalRecord;
      executed.push(updated);
      if (result.ok) {
        this.events.record(
          {
            workspaceId: approval.workspaceId,
            instanceId: approval.instanceId,
          },
          'approval.executed',
          { approvalId: approval.id, actionType: approval.actionType },
        );
      } else {
        this.events.record(
          {
            workspaceId: approval.workspaceId,
            instanceId: approval.instanceId,
          },
          'approval.failed',
          {
            approvalId: approval.id,
            actionType: approval.actionType,
            ruleId: updated.failedGuardRuleId,
          },
        );
        if (approval.actionType === REPO_CHANGE_ACTION_TYPE) {
          await this.cleanupRepoDraft(updated);
        }
      }
    }
    return executed;
  }

  expireStale(): number {
    const now = new Date().toISOString();
    const pending = this.store.find(APPROVALS_COLLECTION, {
      filters: [{ path: 'status', op: 'eq', value: 'pending' }],
    });
    let expired = 0;
    for (const row of pending) {
      const expiresAt = String(row.expiresAt ?? '');
      if (expiresAt && expiresAt <= now) {
        void this.cleanupRepoDraft(row as unknown as ApprovalRecord);
        this.store.patch(APPROVALS_COLLECTION, row.id, { status: 'expired' });
        expired += 1;
      }
    }
    return expired;
  }

  private async cleanupRepoDraft(approval: ApprovalRecord): Promise<void> {
    if (approval.actionType !== REPO_CHANGE_ACTION_TYPE) {
      return;
    }
    const draft = approval.draft as RepoChangeDraft;
    if (!draft.draftBranch || !draft.workspacePath || !draft.publishBranch) {
      return;
    }
    await this.git.deleteDraftBranch(
      draft.workspacePath,
      draft.publishBranch,
      draft.draftBranch,
    );
  }
}