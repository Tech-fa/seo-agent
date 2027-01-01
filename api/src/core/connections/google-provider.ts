import { createServer } from 'node:http';
import type { OAuth2Client } from 'google-auth-library';
import { google } from 'googleapis';
import { LISTEN_HOST } from '../../config/app.config';
import {
  readSecrets,
  writeSecrets,
  type AppSecretsFile,
} from './secrets';
import type { GoogleProviderConfig, TokenExchangeResult } from './provider.interface';

/** Without a limit, one request that hangs would hold up whatever waits for it until the app restarts. */
const REQUEST_TIMEOUT_MS = 120_000;

export class InvalidGrantError extends Error {
  constructor(message = 'invalid_grant') {
    super(message);
    this.name = 'InvalidGrantError';
  }
}

function defaultCreateOAuthClient(
  clientId: string,
  clientSecret: string,
  redirectUri: string,
): OAuth2Client {
  return new google.auth.OAuth2({
    clientId,
    clientSecret,
    redirectUri,
    transporterOptions: { timeout: REQUEST_TIMEOUT_MS },
  });
}

function extractScopes(credentials: unknown): string[] {
  if (
    typeof credentials === 'object' &&
    credentials !== null &&
    'scope' in credentials &&
    typeof (credentials as { scope?: unknown }).scope === 'string'
  ) {
    return (credentials as { scope: string }).scope
      .split(' ')
      .filter((s) => s.length > 0);
  }
  return [];
}

async function defaultExchangeCode(
  client: OAuth2Client,
  code: string,
): Promise<TokenExchangeResult> {
  const { tokens } = await client.getToken(code);
  if (!tokens.refresh_token) {
    throw new Error('Google OAuth did not return a refresh token');
  }
  return {
    refreshToken: tokens.refresh_token,
    grantedScopes: extractScopes(tokens),
  };
}

async function defaultRefreshAccessToken(client: OAuth2Client): Promise<void> {
  try {
    await client.getAccessToken();
  } catch (error) {
    const message =
      error instanceof Error ? error.message : String(error);
    if (message.includes('invalid_grant')) {
      throw new InvalidGrantError();
    }
    throw error;
  }
}

export class GoogleConnectionProvider {
  constructor(private readonly config: GoogleProviderConfig) {}

  private oauthConfig(): { clientId: string; clientSecret: string } {
    const secrets = readSecrets(this.config.appHome);
    const clientId = secrets.google?.clientId;
    const clientSecret = secrets.google?.clientSecret;
    if (!clientId || !clientSecret) {
      throw new Error(
        'Google clientId and clientSecret must be set in secrets.json before connecting',
      );
    }
    return { clientId, clientSecret };
  }

  /**
   * Starts loopback OAuth; returns the URL to open in a browser. Resolves when the redirect completes.
   */
  async startConnectFlow(scopes: string[]): Promise<{
    authorizationUrl: string;
    waitForTokens: Promise<{ refreshToken: string; grantedScopes: string[] }>;
  }> {
    const { clientId, clientSecret } = this.oauthConfig();
    const createClient = this.config.createOAuthClient ?? defaultCreateOAuthClient;

    let resolveWait!: (value: {
      refreshToken: string;
      grantedScopes: string[];
    }) => void;
    let rejectWait!: (reason: unknown) => void;
    const waitForTokens = new Promise<{
      refreshToken: string;
      grantedScopes: string[];
    }>((resolve, reject) => {
      resolveWait = resolve;
      rejectWait = reject;
    });

    let port = 0;
    const server = createServer(async (req, res) => {
      try {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        if (url.pathname !== '/oauth/callback') {
          res.writeHead(404);
          res.end();
          return;
        }
        const error = url.searchParams.get('error');
        if (error) {
          res.writeHead(400);
          res.end('Authorization failed');
          server.close();
          rejectWait(new Error(`Google OAuth error: ${error}`));
          return;
        }
        const code = url.searchParams.get('code');
        if (!code) {
          res.writeHead(400);
          res.end('Missing code');
          return;
        }
        const redirectUri = `http://${LISTEN_HOST}:${port}/oauth/callback`;
        const client = createClient(clientId, clientSecret, redirectUri);
        const exchange = this.config.exchangeCode ?? defaultExchangeCode;
        const result = await exchange(client, code);
        this.persistRefreshToken(result.refreshToken, { clientId, clientSecret });
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html><body>Connected. You can close this tab.</body></html>');
        server.close();
        resolveWait({
          refreshToken: result.refreshToken,
          grantedScopes: result.grantedScopes.length
            ? result.grantedScopes
            : [...scopes],
        });
      } catch (err) {
        res.writeHead(500);
        res.end('Connection failed');
        server.close();
        rejectWait(err);
      }
    });

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, LISTEN_HOST, () => {
        const address = server.address();
        if (!address || typeof address === 'string') {
          reject(new Error('Could not bind loopback OAuth server'));
          return;
        }
        port = address.port;
        resolve();
      });
    });

    const redirectUri = `http://${LISTEN_HOST}:${port}/oauth/callback`;
    const client = createClient(clientId, clientSecret, redirectUri);
    const authorizationUrl = client.generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      scope: scopes,
      redirect_uri: redirectUri,
    });

    return { authorizationUrl, waitForTokens };
  }

  private persistRefreshToken(
    refreshToken: string,
    creds: { clientId: string; clientSecret: string },
  ): void {
    const current = readSecrets(this.config.appHome);
    const next: AppSecretsFile = {
      ...current,
      google: {
        ...current.google,
        clientId: creds.clientId,
        clientSecret: creds.clientSecret,
        refreshToken,
      },
    };
    writeSecrets(this.config.appHome, next);
  }

  async getAuthenticatedClient(scopes: string[]): Promise<OAuth2Client> {
    void scopes;
    const secrets = readSecrets(this.config.appHome);
    const clientId = secrets.google?.clientId;
    const clientSecret = secrets.google?.clientSecret;
    const refreshToken = secrets.google?.refreshToken;
    if (!clientId || !clientSecret || !refreshToken) {
      throw new Error('Google connection is not configured');
    }
    const createClient = this.config.createOAuthClient ?? defaultCreateOAuthClient;
    const client = createClient(clientId, clientSecret, 'http://127.0.0.1');
    client.setCredentials({ refresh_token: refreshToken });
    const refresh = this.config.refreshAccessToken ?? defaultRefreshAccessToken;
    await refresh(client);
    // `requestWithRetry` repeats by status. If the library did too, one request could be sent 24 times.
    client.transporter.defaults = {
      ...client.transporter.defaults,
      retryConfig: { statusCodesToRetry: [] },
    };
    return client;
  }

  clearTokens(): void {
    const current = readSecrets(this.config.appHome);
    if (!current.google) {
      return;
    }
    const next: AppSecretsFile = {
      ...current,
      google: {
        clientId: current.google.clientId,
        clientSecret: current.google.clientSecret,
      },
    };
    writeSecrets(this.config.appHome, next);
  }
}