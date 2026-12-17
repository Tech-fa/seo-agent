import type { IConnectionsService } from '../../../core/sdk';

const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';

/** Label for wait messages when Search Console property access is missing. */
export async function connectedGoogleAccountLabel(
  connections: IConnectionsService,
): Promise<string> {
  try {
    const { google } = await import('googleapis');
    const auth = await connections.getClient('google', [GMAIL_SEND_SCOPE]);
    const gmail = google.gmail({ version: 'v1', auth });
    const res = await connections.request(() =>
      gmail.users.getProfile({ userId: 'me' }),
    );
    const email = res.data.emailAddress;
    if (email) {
      return email;
    }
  } catch {
    // Fall through to generic label.
  }
  return 'the Google account under Settings → Connections';
}