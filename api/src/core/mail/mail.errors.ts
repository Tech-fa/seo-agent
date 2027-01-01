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