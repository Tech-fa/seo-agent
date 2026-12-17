import type { OAuth2Client } from 'google-auth-library';
import type { PackConnectionRequirement } from '../sdk/pack-types';
import type { ConnectionListItem } from './connection.types';
import type { RequestWithRetryOptions } from './request-wrapper';

export type { ConnectionListItem };

/** Public contract for the `connections` core module. */
export interface IConnectionsService {
  readonly moduleId: 'connections';

  missingConnections(
    requirements: PackConnectionRequirement[],
  ): PackConnectionRequirement[];

  listConnections(): ConnectionListItem[];

  connect(provider: string): Promise<{ authorizationUrl: string }>;

  reconnect(provider: string): Promise<{ authorizationUrl: string }>;

  disconnect(provider: string): void;

  getClient(provider: string, scopes: string[]): Promise<OAuth2Client>;

  request<T>(
    fn: () => Promise<T>,
    options?: RequestWithRetryOptions,
  ): Promise<T>;

  /** Recompute scope union after enabled packs change (tests and registry hooks). */
  refreshScopeState(): void;

  /**
   * PageSpeed Insights API key from `$APP_HOME/secrets.json` (`pageSpeedInsightsApiKey`).
   * Packs must not read the secrets file directly.
   */
  getPageSpeedInsightsApiKey(): string | null;
}