import type { OAuth2Client } from 'google-auth-library';

export interface TokenExchangeResult {
  refreshToken: string;
  grantedScopes: string[];
}

export interface GoogleProviderConfig {
  appHome: string;
  createOAuthClient?: (
    clientId: string,
    clientSecret: string,
    redirectUri: string,
  ) => OAuth2Client;
  exchangeCode?: (
    client: OAuth2Client,
    code: string,
  ) => Promise<TokenExchangeResult>;
  refreshAccessToken?: (
    client: OAuth2Client,
  ) => Promise<void>;
}