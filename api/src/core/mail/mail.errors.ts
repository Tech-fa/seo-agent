export type MailErrorCode =
  | 'contact_do_not_contact'
  | 'contact_domain_first_taken'
  | 'contact_address_first_taken'
  | 'contact_follow_up_limit'
  | 'contact_follow_up_too_soon'
  | 'contact_follow_up_without_first'
  | 'contact_missing_sender_name'
  | 'contact_missing_opt_out'
  | 'contact_invalid_address';

export class MailPolicyError extends Error {
  constructor(
    readonly code: MailErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'MailPolicyError';
  }
}

/** Sending failed in a way that leaves open whether the email went out. */
export class MailMaybeSentError extends Error {
  constructor(to: string, cause: unknown) {
    const reason = cause instanceof Error ? cause.message : 'no clear answer from Gmail';
    super(`The email to ${to} may have been sent, so it is not sent again by itself (${reason})`, { cause });
    this.name = 'MailMaybeSentError';
  }
}

/** Errors for a connection that was never made. */
const NOT_CONNECTED = ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED'];

/** Google refused the email or was never reached. After any other error it may have been sent. */
export function wasNotSent(error: unknown): boolean {
  const { status, code } = error as { status?: number; code?: string };
  return status ? status < 500 && status !== 408 : NOT_CONNECTED.includes(code ?? '');
}
