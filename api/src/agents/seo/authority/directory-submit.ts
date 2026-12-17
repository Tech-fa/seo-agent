import { ulid } from 'ulid';
import type {
  IBrowserService,
  IEventsService,
  IInstancesService,
  IStoreService,
  PackActionExecutorContext,
  PackActionExecutorResult,
} from '../../../core/sdk';
import type { DirectorySubmissionDraft } from './types';

const APPROVALS_COLLECTION = 'approvals';
const APPROVAL_TTL_DAYS = 14;

export function requestDirectorySubmissionApproval(input: {
  store: IStoreService;
  events?: IEventsService;
  workspaceId: string;
  instanceId: string;
  kindId: string;
  namespacedActionType: string;
  draft: DirectorySubmissionDraft;
}): { approvalId: string; status: 'pending_approval' } {
  const expiresAt = new Date(
    Date.now() + APPROVAL_TTL_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();
  const approval = input.store.put(APPROVALS_COLLECTION, {
    id: ulid(),
    workspaceId: input.workspaceId,
    instanceId: input.instanceId,
    kindId: input.kindId,
    actionType: input.namespacedActionType,
    summary: input.draft.summary,
    draft: input.draft,
    status: 'pending',
    expiresAt,
  });
  input.events?.record(
    {
      workspaceId: input.workspaceId,
      instanceId: input.instanceId,
    },
    'approval.requested',
    {
      approvalId: approval.id,
      actionType: input.namespacedActionType,
    },
  );
  return { approvalId: String(approval.id), status: 'pending_approval' };
}

export type DirectoryFormFlowResult =
  | { ok: true; outcome: 'submitted' }
  | { ok: false; code: 'login_required' | 'captcha'; url: string }
  | { ok: false; code: 'missing_browser' | 'invalid_draft'; message: string };

export type DirectoryFormFlow = (
  browser: IBrowserService,
  workspaceId: string,
  instanceId: string,
  draft: DirectorySubmissionDraft,
) => Promise<DirectoryFormFlowResult>;

export const defaultDirectoryFormFlow: DirectoryFormFlow = async (
  browser,
  workspaceId,
  instanceId,
  draft,
) => {
  const openResult = await browser.open(
    workspaceId,
    draft.directoryUrl,
    instanceId,
  );
  if ('stopped' in openResult && openResult.stopped) {
    return {
      ok: false,
      code: openResult.status === 'captcha' ? 'captcha' : 'login_required',
      url: openResult.url,
    };
  }

  for (const field of draft.fields) {
    await browser.type(workspaceId, field.selector, field.value);
  }
  await browser.click(workspaceId, draft.submitSelector);
  await browser.waitFor(workspaceId, 'body', 15_000);
  return { ok: true, outcome: 'submitted' };
};

let directoryFormFlowForTests: DirectoryFormFlow | null = null;

/** @internal tests inject a mock browser flow */
export function setDirectoryFormFlowForTests(
  flow: DirectoryFormFlow | null,
): void {
  directoryFormFlowForTests = flow;
}

export async function executeDirectorySubmission(
  ctx: PackActionExecutorContext,
  draft: DirectorySubmissionDraft,
): Promise<DirectoryFormFlowResult> {
  const browser = ctx.services?.browser;
  if (!browser) {
    return { ok: false, code: 'missing_browser', message: 'Browser unavailable' };
  }
  const flow = directoryFormFlowForTests ?? defaultDirectoryFormFlow;
  return flow(browser, ctx.workspaceId, ctx.instanceId, draft);
}

export async function directorySubmissionExecutor(
  ctx: PackActionExecutorContext,
): Promise<PackActionExecutorResult> {
  const draft = ctx.draft as unknown as DirectorySubmissionDraft;
  if (
    !draft?.directoryUrl ||
    !Array.isArray(draft.fields) ||
    !draft.submitSelector
  ) {
    return { ok: false, detail: 'invalid_directory_submission_draft' };
  }

  const result = await executeDirectorySubmission(ctx, draft);
  if (!result.ok) {
    if (result.code === 'login_required' || result.code === 'captcha') {
      const instances = ctx.services?.instances;
      if (instances) {
        instances.transitionState(ctx.instanceId, {
          status: 'waiting',
          reason: result.code === 'captcha' ? 'captcha' : 'login',
          detail: 'url' in result ? result.url : draft.directoryUrl,
        });
      }
      return {
        ok: false,
        detail: `directory_submission_${result.code}`,
      };
    }
    const detail =
      'message' in result ? result.message : String(result.code);
    return { ok: false, detail };
  }
  return { ok: true };
}