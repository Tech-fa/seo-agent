import type { ContactKind } from './contact.types';

export interface MailSendInput {
  to: string;
  subject: string;
  body: string;
  fromEmail: string;
  fromName: string;
}

export interface OutboundMailDraft {
  to: string;
  subject: string;
  body: string;
  contactKind: ContactKind;
}

/** Public contract for the `mail` core module. */
export interface IMailService {
  readonly moduleId: 'mail';

  send(input: MailSendInput): Promise<{ messageId: string }>;

  /** Throws when `sendOutboundDraft` would refuse this draft. */
  checkOutboundDraft(input: { kindId: string; draft: OutboundMailDraft }): void;

  /** Throws `MailMaybeSentError` when it is unclear whether the email went out; it then counts as a contact. */
  sendOutboundDraft(input: {
    workspaceId: string;
    instanceId: string;
    kindId: string;
    draft: OutboundMailDraft;
    /** The same id for every try of one email, so that its own contact does not refuse the next try. */
    approvalId?: string;
    /** Runs when only the sending itself is left. */
    beforeSend?: () => void;
  }): Promise<{ messageId: string }>;

  sendHumanAlert(input: {
    instanceId: string;
    workspaceId: string;
    instanceLabel: string;
    workspaceName: string;
    reason: string;
    detail?: string;
    consoleUrl: string;
    whatToDo: string;
  }): Promise<{ messageId: string } | null>;

  sendTestAlert(): Promise<{ messageId: string }>;
}