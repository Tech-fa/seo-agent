import { Injectable } from '@nestjs/common';
import { AgentsService } from '../agents/agents.service';
import { StoreService } from '../store/store.service';
import {
  CONTACTS_COLLECTION,
  DEFAULT_CONTACT_LEDGER_RULE,
  type ContactKind,
  type ContactLedgerRule,
  type ContactRecord,
} from './contact.types';
import { MailPolicyError } from './mail.errors';
import {
  readPlatformMailSettings,
  type PlatformMailSettings,
} from './platform-mail-settings';

export function parseEmailAddress(raw: string): { email: string; domain: string } {
  const trimmed = raw.trim().toLowerCase();
  const match = /^[^\s@]+@([^\s@]+\.[^\s@]+)$/.exec(trimmed);
  if (!match) {
    throw new MailPolicyError(
      'contact_invalid_address',
      `Invalid email address: ${raw}`,
    );
  }
  return { email: trimmed, domain: match[1] };
}

@Injectable()
export class ContactsService {
  constructor(
    private readonly store: StoreService,
    private readonly agents: AgentsService,
  ) {}

  ledgerRuleForKind(kindId: string): ContactLedgerRule {
    const pack = this.agents.getRegistered(kindId);
    const rule = pack?.contactLedgerRule;
    return {
      firstContactPerDomain:
        rule?.firstContactPerDomain ??
        DEFAULT_CONTACT_LEDGER_RULE.firstContactPerDomain,
      followUps: rule?.followUps ?? DEFAULT_CONTACT_LEDGER_RULE.followUps,
      followUpAfterDays:
        rule?.followUpAfterDays ??
        DEFAULT_CONTACT_LEDGER_RULE.followUpAfterDays,
    };
  }

  validateOutboundDraft(input: {
    kindId: string;
    to: string;
    body: string;
    kind: ContactKind;
    mailSettings?: PlatformMailSettings;
    now?: Date;
    /** The contact of this same email, from an earlier try that may have sent it. */
    ownContactId?: string;
  }): { email: string; domain: string } {
    const settings = input.mailSettings ?? readPlatformMailSettings(this.store);
    if (!settings.mailSenderName.trim()) {
      throw new MailPolicyError(
        'contact_missing_sender_name',
        'Configure your real name in Settings before sending mail',
      );
    }
    if (!input.body.includes(settings.mailOptOutLine)) {
      throw new MailPolicyError(
        'contact_missing_opt_out',
        `Email body must include the configured opt-out line: ${settings.mailOptOutLine}`,
      );
    }

    const { email, domain } = parseEmailAddress(input.to);
    this.assertAllowedRecipient(
      email,
      domain,
      input.kind,
      input.kindId,
      input.now,
      input.ownContactId,
    );
    return { email, domain };
  }

  assertAllowedRecipient(
    email: string,
    domain: string,
    kind: ContactKind,
    kindId: string,
    now = new Date(),
    ownContactId?: string,
  ): void {
    if (this.isDoNotContact(email) || this.isDoNotContactDomain(domain)) {
      throw new MailPolicyError(
        'contact_do_not_contact',
        `Refusing to contact ${email} (do-not-contact)`,
      );
    }

    const rule = this.ledgerRuleForKind(kindId);
    const sends = this.listSendsForAddress(email).filter((row) => row.id !== ownContactId);

    if (kind === 'first') {
      const priorFirstAddress = sends.find((row) => row.kind === 'first');
      if (priorFirstAddress) {
        throw new MailPolicyError(
          'contact_address_first_taken',
          `Already sent a first contact to ${email}`,
        );
      }
      if (rule.firstContactPerDomain) {
        const domainFirst = this.store
          .find(CONTACTS_COLLECTION, {
            filters: [
              { path: 'domain', op: 'eq', value: domain },
              { path: 'kind', op: 'eq', value: 'first' },
            ],
            limit: 10,
          })
          .filter((row) => row.doNotContact !== true && row.id !== ownContactId);
        if (domainFirst.length > 0) {
          throw new MailPolicyError(
            'contact_domain_first_taken',
            `Already sent a first contact to someone at ${domain}`,
          );
        }
      }
      return;
    }

    const firstSend = sends.find((row) => row.kind === 'first');
    if (!firstSend) {
      throw new MailPolicyError(
        'contact_follow_up_without_first',
        `No first contact on record for ${email}`,
      );
    }
    const followUpCount = sends.filter((row) => row.kind === 'follow_up').length;
    if (followUpCount >= rule.followUps) {
      throw new MailPolicyError(
        'contact_follow_up_limit',
        `Follow-up limit (${rule.followUps}) reached for ${email}`,
      );
    }
    const firstAt = Date.parse(firstSend.sentAt);
    const minMs = rule.followUpAfterDays * 24 * 60 * 60 * 1000;
    if (now.getTime() - firstAt < minMs) {
      throw new MailPolicyError(
        'contact_follow_up_too_soon',
        `Follow-up for ${email} is allowed after ${rule.followUpAfterDays} days from the first contact`,
      );
    }
  }

  isDoNotContact(email: string): boolean {
    return this.store
      .find(CONTACTS_COLLECTION, {
        filters: [{ path: 'email', op: 'eq', value: email }],
        limit: 20,
      })
      .some((row) => row.doNotContact === true);
  }

  isDoNotContactDomain(domain: string): boolean {
    return this.store
      .find(CONTACTS_COLLECTION, {
        filters: [{ path: 'domain', op: 'eq', value: domain }],
        limit: 50,
      })
      .some((row) => row.doNotContact === true);
  }

  /** Counts the address as contacted. Called just before the sending, so a crash cannot lose it. */
  recordSend(input: {
    id?: string;
    instanceId: string;
    workspaceId: string;
    email: string;
    domain: string;
    kind: ContactKind;
  }): ContactRecord {
    const doc = this.store.put(CONTACTS_COLLECTION, {
      id: input.id,
      instanceId: input.instanceId,
      workspaceId: input.workspaceId,
      email: input.email,
      domain: input.domain,
      kind: input.kind,
      sentAt: new Date().toISOString(),
    });
    return doc as unknown as ContactRecord;
  }

  hasSend(id: string): boolean {
    return this.store.get(CONTACTS_COLLECTION, id) !== null;
  }

  confirmSend(id: string, messageId: string): void {
    this.store.patch(CONTACTS_COLLECTION, id, {
      messageId,
      sentAt: new Date().toISOString(),
    });
  }

  removeSend(id: string): void {
    this.store.delete(CONTACTS_COLLECTION, id);
  }

  listSendsForAddress(email: string): ContactRecord[] {
    return this.store
      .find(CONTACTS_COLLECTION, {
        filters: [{ path: 'email', op: 'eq', value: email }],
        sort: [{ path: 'sentAt', direction: 'asc' }],
      })
      .filter((row) => row.doNotContact !== true)
      .map((row) => row as unknown as ContactRecord);
  }
}