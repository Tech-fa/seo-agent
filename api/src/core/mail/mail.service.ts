import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { ConnectionsService } from '../connections/connections.service';
import type { IConnectionsService } from '../connections/connections.service.interface';
import { EventsService } from '../store/events.service';
import { StoreService } from '../store/store.service';
import { ContactsService } from './contacts.service';
import {
  createGmailClient,
  GMAIL_SEND_SCOPES,
  type IGmailClient,
} from './gmail-client';
import type { IMailService, MailSendInput, OutboundMailDraft } from './mail.service.interface';
import {
  patchPlatformMailSettings,
  readPlatformMailSettings,
} from './platform-mail-settings';
import { buildRfc5322PlainText, toGmailRaw } from './rfc5322';

@Injectable()
export class MailService implements IMailService {
  readonly moduleId = 'mail' as const;

  private testGmailClient: IGmailClient | null = null;

  constructor(
    @Inject(forwardRef(() => ConnectionsService))
    private readonly connections: IConnectionsService,
    private readonly store: StoreService,
    private readonly events: EventsService,
    private readonly contacts: ContactsService,
  ) {}

  /** @internal Unit tests inject a mocked Gmail client. */
  setGmailClientForTests(client: IGmailClient | null): void {
    this.testGmailClient = client;
  }

  private async gmail(): Promise<IGmailClient> {
    if (this.testGmailClient) {
      return this.testGmailClient;
    }
    const auth = await this.connections.getClient('google', GMAIL_SEND_SCOPES);
    return createGmailClient(auth);
  }

  private formatFrom(input: MailSendInput): string {
    const name = input.fromName.trim();
    if (!name) {
      return input.fromEmail;
    }
    if (/^[\x20-\x7E]*$/.test(name)) {
      return `${name} <${input.fromEmail}>`;
    }
    const encoded = Buffer.from(name, 'utf8').toString('base64');
    return `=?UTF-8?B?${encoded}?= <${input.fromEmail}>`;
  }

  async send(input: MailSendInput): Promise<{ messageId: string }> {
    const message = buildRfc5322PlainText({
      from: this.formatFrom(input),
      to: input.to,
      subject: input.subject,
      body: input.body,
    });
    const raw = toGmailRaw(message);
    const client = await this.gmail();
    const result = await this.connections.request(() => client.sendRaw(raw), {
      quotaKey: 'gmail.send',
      onlyRetryRefused: true,
    });
    this.events.record(
      { workspaceId: undefined, instanceId: undefined },
      'mail.sent',
      {
        to: input.to,
        subject: input.subject,
        messageId: result.id,
      },
    );
    return { messageId: result.id };
  }

  checkOutboundDraft(input: { kindId: string; draft: OutboundMailDraft }): void {
    this.contacts.validateOutboundDraft({
      kindId: input.kindId,
      to: input.draft.to,
      body: input.draft.body,
      kind: input.draft.contactKind,
    });
  }

  async sendOutboundDraft(input: {
    workspaceId: string;
    instanceId: string;
    kindId: string;
    draft: OutboundMailDraft;
  }): Promise<{ messageId: string }> {
    const settings = readPlatformMailSettings(this.store);
    const { email, domain } = this.contacts.validateOutboundDraft({
      kindId: input.kindId,
      to: input.draft.to,
      body: input.draft.body,
      kind: input.draft.contactKind,
      mailSettings: settings,
    });
    const fromEmail = await this.resolveFromEmail();
    const { messageId } = await this.send({
      to: email,
      subject: input.draft.subject,
      body: input.draft.body,
      fromEmail,
      fromName: settings.mailSenderName,
    });
    this.contacts.recordSend({
      instanceId: input.instanceId,
      workspaceId: input.workspaceId,
      email,
      domain,
      kind: input.draft.contactKind,
      messageId,
    });
    return { messageId };
  }

  async sendHumanAlert(input: {
    instanceId: string;
    workspaceId: string;
    instanceLabel: string;
    workspaceName: string;
    reason: string;
    detail?: string;
    consoleUrl: string;
    whatToDo: string;
  }): Promise<{ messageId: string } | null> {
    const settings = readPlatformMailSettings(this.store);
    const to = settings.alertEmail ?? (await this.resolveFromEmail());
    if (!to) {
      return null;
    }
    const subject = `[Agents] ${input.instanceLabel} needs you: ${input.reason}`;
    const lines = [
      `Instance: ${input.instanceLabel}`,
      `Workspace: ${input.workspaceName}`,
      `Reason: ${input.reason}`,
      input.detail ? `URL / detail: ${input.detail}` : '',
      `Console: ${input.consoleUrl}`,
      '',
      'What to do:',
      input.whatToDo,
      '',
      'Resume the instance in the console when you are done, or wait for the platform to detect the issue is resolved.',
    ].filter(Boolean);
    const fromEmail = await this.resolveFromEmail();
    return this.send({
      to,
      subject,
      body: lines.join('\n'),
      fromEmail,
      fromName: 'Agent platform',
    });
  }

  async sendTestAlert(): Promise<{ messageId: string }> {
    const settings = readPlatformMailSettings(this.store);
    const to = settings.alertEmail ?? (await this.resolveFromEmail());
    if (!to) {
      throw new Error('Connect Google and set alert email before testing alerts');
    }
    return this.send({
      to,
      subject: '[Agents] Test alert',
      body: 'This is a test alert from your Agent platform settings.',
      fromEmail: await this.resolveFromEmail(),
      fromName: 'Agent platform',
    });
  }

  private async resolveFromEmail(): Promise<string> {
    const settings = readPlatformMailSettings(this.store);
    if (settings.connectedGoogleEmail) {
      return settings.connectedGoogleEmail;
    }
    const client = await this.gmail();
    const email = await this.connections.request(
      () => client.getProfileEmail(),
      { quotaKey: 'gmail.users.getProfile' },
    );
    if (email) {
      patchPlatformMailSettings(this.store, { connectedGoogleEmail: email });
      return email;
    }
    throw new Error('Could not resolve the connected Gmail address');
  }
}