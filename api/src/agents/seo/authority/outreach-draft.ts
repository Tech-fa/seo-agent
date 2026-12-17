import { ulid } from 'ulid';
import type { IEventsService, IStoreService } from '../../../core/sdk';
import type { OutreachDraftInput } from './types';

const PLATFORM_CONFIG_COLLECTION = 'platform_config';
const PLATFORM_CONFIG_ID = 'global';

export const DEFAULT_MAIL_OPT_OUT_LINE =
  'Reply "no thanks" and I will not write again.';

const APPROVALS_COLLECTION = 'approvals';
const APPROVAL_TTL_DAYS = 14;

export interface MailSettingsShape {
  mailSenderName: string;
  mailOptOutLine: string;
}

export function readMailSettingsFromStore(
  store: IStoreService,
): MailSettingsShape {
  const doc = store.get(PLATFORM_CONFIG_COLLECTION, PLATFORM_CONFIG_ID);
  return {
    mailSenderName:
      typeof doc?.mailSenderName === 'string' ? doc.mailSenderName : '',
    mailOptOutLine:
      typeof doc?.mailOptOutLine === 'string' && doc.mailOptOutLine.length > 0
        ? doc.mailOptOutLine
        : DEFAULT_MAIL_OPT_OUT_LINE,
  };
}

export function validateOutreachDraftBody(
  body: string,
  settings: MailSettingsShape,
): { ok: true } | { ok: false; code: string; message: string } {
  if (!settings.mailSenderName.trim()) {
    return {
      ok: false,
      code: 'contact_missing_sender_name',
      message: 'Configure your real name in Settings before drafting outreach',
    };
  }
  if (!body.includes(settings.mailOptOutLine)) {
    return {
      ok: false,
      code: 'contact_missing_opt_out',
      message: 'Email body must include the configured opt-out line',
    };
  }
  return { ok: true };
}

export function requestSeoOutreachApproval(input: {
  store: IStoreService;
  events?: IEventsService;
  workspaceId: string;
  instanceId: string;
  kindId: string;
  namespacedOutreachAction: string;
  draft: OutreachDraftInput;
}): { approvalId: string; status: 'pending_approval' } {
  const settings = readMailSettingsFromStore(input.store);
  const bodyCheck = validateOutreachDraftBody(input.draft.body, settings);
  if (!bodyCheck.ok) {
    throw new Error(bodyCheck.message);
  }
  const expiresAt = new Date(
    Date.now() + APPROVAL_TTL_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();
  const summary =
    input.draft.summary ?? `Outreach to ${input.draft.to} (${input.draft.contactKind})`;
  const approval = input.store.put(APPROVALS_COLLECTION, {
    id: ulid(),
    workspaceId: input.workspaceId,
    instanceId: input.instanceId,
    kindId: input.kindId,
    actionType: input.namespacedOutreachAction,
    summary,
    draft: {
      to: input.draft.to,
      subject: input.draft.subject,
      body: input.draft.body,
      contactKind: input.draft.contactKind,
    },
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
      actionType: input.namespacedOutreachAction,
    },
  );
  return { approvalId: String(approval.id), status: 'pending_approval' };
}