export const CONTACTS_COLLECTION = 'contacts' as const;

export type ContactKind = 'first' | 'follow_up';

export interface ContactRecord {
  id: string;
  workspaceId?: string;
  instanceId: string;
  email: string;
  domain: string;
  kind: ContactKind;
  /** Missing when it is unclear whether the email went out. */
  messageId?: string;
  sentAt: string;
  doNotContact?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ContactLedgerRule {
  firstContactPerDomain: boolean;
  followUps: number;
  followUpAfterDays: number;
}

export const DEFAULT_CONTACT_LEDGER_RULE: ContactLedgerRule = {
  firstContactPerDomain: true,
  followUps: 1,
  followUpAfterDays: 7,
};