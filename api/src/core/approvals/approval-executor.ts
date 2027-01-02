import type { AgentsService } from '../agents/agents.service';
import type { GitService } from '../git/git.service';
import { APPROVALS_COLLECTION, type ApprovalRecord, type RepoChangeDraft } from './approval.types';
import {
  BROWSER_SUBMIT_ACTION_TYPE,
  CHANGE_REVERT_ACTION_TYPE,
  MAIL_SEND_ACTION_TYPE,
  REPO_CHANGE_ACTION_TYPE,
} from './platform-action-types';
import type { ChangeRevertDraft } from './approval.types';
import { MailMaybeSentError, MailPolicyError } from '../mail/mail.errors';
import type { MailService } from '../mail/mail.service';
import type { OutboundMailDraft } from '../mail/mail.service.interface';
import type { BrowserService } from '../browser/browser.service';
import type { InstancesService } from '../instances/instances.service';
import { INSTANCES_COLLECTION } from '../instances/instance.types';
import type { StoreService } from '../store/store.service';

export interface ApprovalExecutorDeps {
  agents: AgentsService;
  git: GitService;
  mail: MailService;
  store: StoreService;
  browser?: BrowserService;
  instances?: InstancesService;
}

function isOutboundMailDraft(draft: unknown): draft is OutboundMailDraft {
  if (!draft || typeof draft !== 'object') {
    return false;
  }
  const row = draft as Record<string, unknown>;
  return (
    typeof row.to === 'string' &&
    typeof row.subject === 'string' &&
    typeof row.body === 'string' &&
    (row.contactKind === 'first' || row.contactKind === 'follow_up')
  );
}

export type ApprovalExecutionResult =
  | { ok: true; patch: Partial<ApprovalRecord> }
  | { ok: false; patch: Partial<ApprovalRecord> };

function resolveKindId(
  approval: ApprovalRecord,
  store: StoreService,
): string {
  if (approval.kindId) {
    return approval.kindId;
  }
  const doc = store.get(INSTANCES_COLLECTION, approval.instanceId);
  return doc ? String(doc.kindId) : '';
}

export async function executeApproval(
  approval: ApprovalRecord,
  deps: ApprovalExecutorDeps,
): Promise<ApprovalExecutionResult> {
  if (approval.actionType === REPO_CHANGE_ACTION_TYPE) {
    return executeRepoChange(approval, deps);
  }
  if (approval.actionType === MAIL_SEND_ACTION_TYPE) {
    return executeMailSend(approval, deps);
  }
  if (
    approval.actionType === CHANGE_REVERT_ACTION_TYPE ||
    approval.actionType.endsWith('.change.revert')
  ) {
    return executeChangeRevert(approval, deps);
  }
  if (approval.actionType === BROWSER_SUBMIT_ACTION_TYPE) {
    return {
      ok: false,
      patch: {
        status: 'failed',
        executionDetail: 'browser.submit executor not implemented',
      },
    };
  }

  if (
    approval.actionType.endsWith('.outreach') &&
    isOutboundMailDraft(approval.draft)
  ) {
    return executeMailSend(approval, deps);
  }

  const kindId = resolveKindId(approval, deps.store);
  if (!kindId) {
    return {
      ok: false,
      patch: {
        status: 'failed',
        executionDetail: 'Missing instance kind for pack action',
      },
    };
  }

  for (const executor of deps.agents.getActionExecutors(kindId)) {
    if (executor.namespacedActionTypeId !== approval.actionType) {
      continue;
    }
    const result = await executor.execute({
      store: deps.store,
      workspaceId: approval.workspaceId,
      instanceId: approval.instanceId,
      kindId,
      draft: approval.draft as Record<string, unknown>,
      services: {
        mail: deps.mail,
        browser: deps.browser,
        instances: deps.instances,
      },
    });
    if (!result.ok) {
      return {
        ok: false,
        patch: {
          status: 'failed',
          executionDetail: result.detail ?? 'Pack executor refused',
          failedGuardRuleId: result.guardRuleId,
        },
      };
    }
    return { ok: true, patch: { status: 'executed' } };
  }

  return {
    ok: false,
    patch: {
      status: 'failed',
      executionDetail: `No executor for ${approval.actionType}`,
    },
  };
}

async function executeRepoChange(
  approval: ApprovalRecord,
  deps: ApprovalExecutorDeps,
): Promise<ApprovalExecutionResult> {
  const draft = approval.draft as RepoChangeDraft;
  if (!draft.draftBranch || !draft.workspacePath) {
    return {
      ok: false,
      patch: {
        status: 'failed',
        executionDetail: 'Invalid repo.change draft',
      },
    };
  }

  const outcome = await deps.git.applyApprovedRepoDraft({
    workspacePath: draft.workspacePath,
    publishBranch: draft.publishBranch,
    buildCommand: draft.buildCommand,
    originUrl: draft.originUrl,
    kindId: draft.kindId,
    taskId: draft.taskId,
    instanceId: approval.instanceId,
    workspaceId: approval.workspaceId,
    summary: draft.summary,
    changeKind: draft.changeKind,
    targets: draft.targets,
    draftBranch: draft.draftBranch,
  });

  if (!outcome.ok) {
    if (outcome.refusal) {
      return {
        ok: false,
        patch: {
          status: 'failed',
          failedGuardRuleId: outcome.refusal.ruleId,
          executionDetail: outcome.refusal.message,
        },
      };
    }
    return {
      ok: false,
      patch: {
        status: 'failed',
        executionDetail: outcome.detail ?? 'Repo draft execution failed',
      },
    };
  }

  return { ok: true, patch: { status: 'executed' } };
}

async function executeChangeRevert(
  approval: ApprovalRecord,
  deps: ApprovalExecutorDeps,
): Promise<ApprovalExecutionResult> {
  const draft = approval.draft as ChangeRevertDraft;
  if (!draft.commitSha || !draft.workspacePath) {
    return {
      ok: false,
      patch: {
        status: 'failed',
        executionDetail: 'Invalid change.revert draft',
      },
    };
  }
  const outcome = await deps.git.revert({
    workspacePath: draft.workspacePath,
    publishBranch: draft.publishBranch,
    buildCommand: draft.buildCommand,
    originUrl: draft.originUrl,
    kindId: draft.kindId,
    instanceId: approval.instanceId,
    workspaceId: approval.workspaceId,
    changeId: draft.changeId,
    commitSha: draft.commitSha,
  });
  if (!outcome.ok) {
    return {
      ok: false,
      patch: {
        status: 'failed',
        executionDetail: outcome.detail ?? 'Revert failed',
      },
    };
  }
  return { ok: true, patch: { status: 'executed' } };
}

async function executeMailSend(
  approval: ApprovalRecord,
  deps: ApprovalExecutorDeps,
): Promise<ApprovalExecutionResult> {
  const kindId = resolveKindId(approval, deps.store);
  try {
    const { messageId } = await deps.mail.sendOutboundDraft({
      workspaceId: approval.workspaceId,
      instanceId: approval.instanceId,
      kindId,
      draft: approval.draft as OutboundMailDraft,
      approvalId: approval.id,
      // Stored before the sending, so that even a crash cannot send the email twice.
      beforeSend: () => {
        deps.store.patch(APPROVALS_COLLECTION, approval.id, { status: 'maybe_sent' });
      },
    });
    return { ok: true, patch: { status: 'executed', messageId } };
  } catch (error) {
    // Trying again cannot help, and a throw here would stop every later pass.
    if (error instanceof MailPolicyError) {
      return {
        ok: false,
        patch: { status: 'failed', executionDetail: error.message },
      };
    }
    if (error instanceof MailMaybeSentError) {
      return {
        ok: false,
        patch: { status: 'maybe_sent', executionDetail: error.message },
      };
    }
    // Not sent. The owner can have decided during the sending; that decision stays.
    if (deps.store.get(APPROVALS_COLLECTION, approval.id)?.status === 'maybe_sent') {
      deps.store.patch(APPROVALS_COLLECTION, approval.id, { status: 'approved' });
    }
    throw error;
  }
}