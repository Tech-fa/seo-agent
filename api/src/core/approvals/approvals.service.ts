import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { AgentsService } from '../agents/agents.service';
import { toInstanceRecord } from '../instances/instance.mapper';
import { INSTANCES_COLLECTION } from '../instances/instance.types';
import { MailService } from '../mail/mail.service';
import { MAIL_SEND_ACTION_TYPE, PLATFORM_ACTION_TYPES } from '../mail/platform-action-types';
import type { OutboundMailDraft } from '../mail/mail.service.interface';
import { EventsService } from '../store/events.service';
import { StoreService } from '../store/store.service';
import {
  APPROVALS_COLLECTION,
  type ApprovalRecord,
} from './approval.types';
import type {
  IApprovalsService,
  RequestApprovalInput,
} from './approvals.service.interface';

@Injectable()
export class ApprovalsService implements IApprovalsService {
  readonly moduleId = 'approvals' as const;

  constructor(
    private readonly store: StoreService,
    private readonly events: EventsService,
    private readonly agents: AgentsService,
    @Inject(forwardRef(() => MailService))
    private readonly mail: MailService,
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
    const doc = this.store.put(APPROVALS_COLLECTION, {
      workspaceId: input.workspaceId,
      instanceId: input.instanceId,
      actionType: input.actionType,
      summary: input.summary,
      draft: input.draft,
      status: 'pending',
    });
    this.events.record(
      {
        workspaceId: input.workspaceId,
        instanceId: input.instanceId,
      },
      'approval.requested',
      { approvalId: doc.id, actionType: input.actionType },
    );
    return doc as unknown as ApprovalRecord;
  }

  get(id: string): ApprovalRecord | null {
    const doc = this.store.get(APPROVALS_COLLECTION, id);
    return doc ? (doc as unknown as ApprovalRecord) : null;
  }

  listPending(): ApprovalRecord[] {
    return this.store
      .find(APPROVALS_COLLECTION, {
        filters: [{ path: 'status', op: 'eq', value: 'pending' }],
        sort: [{ path: 'createdAt', direction: 'asc' }],
      })
      .map((row) => row as unknown as ApprovalRecord);
  }

  async approve(
    id: string,
    draftPatch?: Partial<OutboundMailDraft>,
  ): Promise<ApprovalRecord> {
    const current = this.get(id);
    if (!current || current.status !== 'pending') {
      throw new Error('Approval is not pending');
    }
    const draft = { ...current.draft, ...draftPatch } as OutboundMailDraft;
    this.store.patch(APPROVALS_COLLECTION, id, {
      draft,
      status: 'approved',
    });
    const approved = this.get(id)!;
    return this.executeMailIfNeeded(approved);
  }

  reject(id: string, note: string): ApprovalRecord {
    const current = this.get(id);
    if (!current || current.status !== 'pending') {
      throw new Error('Approval is not pending');
    }
    const doc = this.store.patch(APPROVALS_COLLECTION, id, {
      status: 'rejected',
      rejectionNote: note,
    });
    return doc as unknown as ApprovalRecord;
  }

  async executeApprovedForInstance(
    instanceId: string,
  ): Promise<ApprovalRecord[]> {
    const rows = this.store.find(APPROVALS_COLLECTION, {
      instanceId,
      filters: [{ path: 'status', op: 'eq', value: 'approved' }],
    });
    const executed: ApprovalRecord[] = [];
    for (const row of rows) {
      executed.push(
        await this.executeMailIfNeeded(row as unknown as ApprovalRecord),
      );
    }
    return executed;
  }

  private async executeMailIfNeeded(
    approval: ApprovalRecord,
  ): Promise<ApprovalRecord> {
    if (approval.status !== 'approved') {
      return approval;
    }
    if (approval.actionType !== MAIL_SEND_ACTION_TYPE) {
      this.store.patch(APPROVALS_COLLECTION, approval.id, {
        status: 'executed',
      });
      return this.get(approval.id)!;
    }
    const instance = this.store.get(INSTANCES_COLLECTION, approval.instanceId);
    const kindId = instance ? String(instance.kindId) : '';
    const { messageId } = await this.mail.sendOutboundDraft({
      workspaceId: approval.workspaceId,
      instanceId: approval.instanceId,
      kindId,
      draft: approval.draft as OutboundMailDraft,
    });
    const doc = this.store.patch(APPROVALS_COLLECTION, approval.id, {
      status: 'executed',
      messageId,
    });
    return doc as unknown as ApprovalRecord;
  }
}