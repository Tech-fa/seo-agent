import { forwardRef, Inject, Injectable, OnModuleInit } from '@nestjs/common';
import type { IInstancesService } from '../instances/instances.service.interface';
import { InstancesService } from '../instances/instances.service';
import type { OAuth2Client } from 'google-auth-library';
import { resolveAppHome } from '../../config/app.config';
import { AgentsService } from '../agents/agents.service';
import { INSTANCES_COLLECTION, type InstanceState } from '../instances/instance.types';
import { toInstanceRecord } from '../instances/instance.mapper';
import type { PackConnectionRequirement } from '../sdk/pack-types';
import { patchPlatformMailSettings } from '../mail/platform-mail-settings';
import { StoreService } from '../store/store.service';
import {
  CONNECTIONS_COLLECTION,
  type ConnectionDocumentBody,
} from './connection.types';
import { ConnectionDomainError, ConnectionErrorCode } from './connection.errors';
import type { IConnectionsService } from './connections.service.interface';
import { GoogleConnectionProvider, InvalidGrantError } from './google-provider';
import { hasGoogleRefreshToken, readSecrets } from './secrets';
import {
  connectionStatusFromScopes,
  packsUsingProvider,
  requiredGoogleScopesFromPacks,
  requirementSatisfied,
} from './scopes';
import {
  InMemoryDailyQuotaLimiter,
  type RequestWithRetryOptions,
  requestWithRetry,
} from './request-wrapper';

const GOOGLE_PROVIDER = 'google' as const;

@Injectable()
export class ConnectionsService implements IConnectionsService, OnModuleInit {
  readonly moduleId = 'connections' as const;

  private readonly appHome: string;
  private readonly google: GoogleConnectionProvider;
  private readonly quotaLimiter = new InMemoryDailyQuotaLimiter();
  private readonly connectInFlight = new Map<string, Promise<void>>();

  constructor(
    private readonly store: StoreService,
    private readonly agents: AgentsService,
    @Inject(forwardRef(() => InstancesService))
    private readonly instances: IInstancesService,
  ) {
    this.appHome = resolveAppHome();
    this.google = new GoogleConnectionProvider({ appHome: this.appHome });
  }

  /** @internal Unit tests override app data directory and Google provider. */
  configureForTests(input: {
    appHome?: string;
    google?: GoogleConnectionProvider;
  }): void {
    if (input.appHome) {
      (this as unknown as { appHome: string }).appHome = input.appHome;
    }
    if (input.google) {
      (this as unknown as { google: GoogleConnectionProvider }).google =
        input.google;
    }
  }

  onModuleInit(): void {
    this.refreshScopeState();
  }

  refreshScopeState(): void {
    this.syncGoogleConnection();
    this.applyReconnectWaits(GOOGLE_PROVIDER);
  }

  listConnections() {
    const packs = this.agents.listEnabledPacks();
    const requiredScopes = requiredGoogleScopesFromPacks(packs);
    const doc = this.getConnectionBody(GOOGLE_PROVIDER);
    return [
      {
        provider: GOOGLE_PROVIDER,
        status: doc.status,
        requiredScopes,
        grantedScopes: doc.grantedScopes,
        usingPacks: packsUsingProvider(packs, GOOGLE_PROVIDER),
      },
    ];
  }

  missingConnections(
    requirements: PackConnectionRequirement[],
  ): PackConnectionRequirement[] {
    this.syncGoogleConnection();
    return requirements.filter((req) => {
      const doc = this.getConnectionBody(req.provider);
      return !requirementSatisfied(req, doc.grantedScopes, doc.status);
    });
  }

  async connect(provider: string): Promise<{ authorizationUrl: string }> {
    return this.startOAuth(provider);
  }

  async reconnect(provider: string): Promise<{ authorizationUrl: string }> {
    return this.startOAuth(provider);
  }

  disconnect(provider: string): void {
    this.requireProvider(provider);
    this.google.clearTokens();
    this.forgetAccountEmail();
    this.persistConnection(
      provider,
      this.bodyForProvider(provider, {
        status: 'missing',
        grantedScopes: [],
      }),
    );
    this.applyReconnectWaits(provider);
  }

  /** The next connection can be another account; mail looks the address up again. */
  private forgetAccountEmail(): void {
    patchPlatformMailSettings(this.store, { connectedGoogleEmail: undefined });
  }

  async getClient(provider: string, scopes: string[]): Promise<OAuth2Client> {
    this.requireProvider(provider);
    const doc = this.getConnectionBody(GOOGLE_PROVIDER);
    if (doc.status !== 'connected') {
      throw new Error('Google connection is not ready');
    }
    try {
      return await this.google.getAuthenticatedClient(scopes);
    } catch (error) {
      if (error instanceof InvalidGrantError) {
        this.markReconnectNeeded(GOOGLE_PROVIDER);
        this.applyReconnectWaits(GOOGLE_PROVIDER);
      }
      throw error;
    }
  }

  async request<T>(
    fn: () => Promise<T>,
    options?: RequestWithRetryOptions,
  ): Promise<T> {
    return requestWithRetry(fn, {
      ...options,
      quotaLimiter: options?.quotaLimiter ?? this.quotaLimiter,
    });
  }

  private async startOAuth(
    provider: string,
  ): Promise<{ authorizationUrl: string }> {
    this.requireProvider(provider);
    if (this.connectInFlight.has(provider)) {
      throw new ConnectionDomainError(
        ConnectionErrorCode.CONNECT_IN_PROGRESS,
        'A connect flow is already running for this provider',
      );
    }

    const packs = this.agents.listEnabledPacks();
    const scopes = requiredGoogleScopesFromPacks(packs);
    const { authorizationUrl, waitForTokens } =
      await this.google.startConnectFlow(scopes);

    const flowPromise = waitForTokens
      .then((tokens) => {
        this.forgetAccountEmail();
        const status = connectionStatusFromScopes(
          tokens.grantedScopes,
          scopes,
          true,
        );
        this.persistConnection(
          provider,
          this.bodyForProvider(provider, {
            status,
            grantedScopes: tokens.grantedScopes,
            connectedAt: new Date().toISOString(),
          }),
        );
        this.syncGoogleConnection();
        this.applyReconnectWaits(provider);
      })
      .catch(() => {
        throw new ConnectionDomainError(
          ConnectionErrorCode.CONNECT_FAILED,
          'Google OAuth connect failed',
        );
      })
      .finally(() => {
        this.connectInFlight.delete(provider);
      });

    this.connectInFlight.set(provider, flowPromise);
    return { authorizationUrl };
  }

  private requireProvider(provider: string): void {
    if (provider !== GOOGLE_PROVIDER) {
      throw new ConnectionDomainError(
        ConnectionErrorCode.PROVIDER_NOT_FOUND,
        `Unknown provider: ${provider}`,
      );
    }
  }

  private connectionId(provider: string): string {
    return provider;
  }

  private bodyForProvider(
    provider: string,
    patch: Partial<ConnectionDocumentBody>,
  ): ConnectionDocumentBody {
    return {
      provider,
      status: patch.status ?? 'missing',
      grantedScopes: patch.grantedScopes ?? [],
      connectedAt: patch.connectedAt,
    };
  }

  private persistConnection(
    provider: string,
    body: ConnectionDocumentBody,
  ): void {
    this.store.put(CONNECTIONS_COLLECTION, {
      id: this.connectionId(provider),
      ...body,
    });
  }

  private getConnectionBody(provider: string): ConnectionDocumentBody {
    const doc = this.store.get(CONNECTIONS_COLLECTION, this.connectionId(provider));
    if (!doc) {
      return this.bodyForProvider(provider, { status: 'missing', grantedScopes: [] });
    }
    return {
      provider,
      status: (doc.status as ConnectionDocumentBody['status']) ?? 'missing',
      grantedScopes: (doc.grantedScopes as string[]) ?? [],
      connectedAt: doc.connectedAt as string | undefined,
    };
  }

  private syncGoogleConnection(): void {
    const packs = this.agents.listEnabledPacks();
    const required = requiredGoogleScopesFromPacks(packs);
    const hasToken = hasGoogleRefreshToken(this.appHome);
    const current = this.getConnectionBody(GOOGLE_PROVIDER);
    const granted = current.grantedScopes;
    const status = connectionStatusFromScopes(granted, required, hasToken);
    if (status === current.status && status !== 'reconnect_needed') {
      return;
    }
    if (status === current.status && status === 'connected') {
      return;
    }
    this.persistConnection(
      GOOGLE_PROVIDER,
      this.bodyForProvider(GOOGLE_PROVIDER, {
        status,
        grantedScopes: granted,
        connectedAt: current.connectedAt,
      }),
    );
  }

  private markReconnectNeeded(provider: string): void {
    const current = this.getConnectionBody(provider);
    this.persistConnection(
      provider,
      this.bodyForProvider(provider, {
        status: 'reconnect_needed',
        grantedScopes: current.grantedScopes,
        connectedAt: current.connectedAt,
      }),
    );
  }

  private applyReconnectWaits(provider: string): void {
    const doc = this.getConnectionBody(provider);
    if (doc.status === 'connected') {
      return;
    }
    const detail =
      doc.status === 'reconnect_needed'
        ? 'Reconnect your Google account for the scopes your packs need'
        : 'Connect your Google account in Settings';

    for (const instance of this.store.find(INSTANCES_COLLECTION, {})) {
      const record = toInstanceRecord(instance);
      if (record.state.status === 'archived' || record.state.status === 'paused') {
        continue;
      }
      const pack = this.agents.getRegistered(record.kindId);
      const needs = (pack?.manifest.requires.connections ?? []).some(
        (c) => c.provider === provider,
      );
      if (!needs) {
        continue;
      }
      const next: InstanceState = {
        status: 'waiting',
        reason: 'reconnect',
        detail,
      };
      if (
        record.state.status === 'waiting' &&
        record.state.reason === next.reason &&
        record.state.detail === next.detail
      ) {
        continue;
      }
      this.instances.transitionState(record.id, next);
    }
  }

  getPageSpeedInsightsApiKey(): string | null {
    const secrets = readSecrets(this.appHome);
    const key = secrets.pageSpeedInsightsApiKey;
    return typeof key === 'string' && key.length > 0 ? key : null;
  }
}