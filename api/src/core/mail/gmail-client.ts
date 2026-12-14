import { google } from 'googleapis';
import type { OAuth2Client } from 'google-auth-library';
import { PLATFORM_GOOGLE_SCOPES } from '../connections/platform-scopes';

export interface GmailSendResult {
  id: string;
}

export interface IGmailClient {
  sendRaw(raw: string): Promise<GmailSendResult>;
  getProfileEmail(): Promise<string | null>;
}

export function createGmailClient(auth: OAuth2Client): IGmailClient {
  const gmail = google.gmail({ version: 'v1', auth });
  return {
    async sendRaw(raw: string) {
      const res = await gmail.users.messages.send({
        userId: 'me',
        requestBody: { raw },
      });
      const id = res.data.id;
      if (!id) {
        throw new Error('Gmail API did not return a message id');
      }
      return { id };
    },
    async getProfileEmail() {
      const res = await gmail.users.getProfile({ userId: 'me' });
      return res.data.emailAddress ?? null;
    },
  };
}

export const GMAIL_SEND_SCOPES = [...PLATFORM_GOOGLE_SCOPES];