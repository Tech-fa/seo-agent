import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { OAuth2Client } from 'google-auth-library';
import { defineAgentPack } from '../sdk/define-agent-pack';
import { AgentsService } from '../agents/agents.service';
import { EventsService } from '../store/events.service';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import { toInstanceRecord } from '../instances/instance.mapper';
import { INSTANCES_COLLECTION, type InstanceState } from '../instances/instance.types';
import type { IInstancesService } from '../instances/instances.service.interface';
import { ConnectionsService } from './connections.service';
import {
  GoogleConnectionProvider,
  InvalidGrantError,
} from './google-provider';
import { writeSecrets } from './secrets';

describe('Google provider (AC-2)', () => {
  it('sets instances waiting reconnect when token refresh returns invalid_grant', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'google-ac2-'));
    const appHome = join(dir, 'app-home');
    mkdirSync(appHome);

    const sqlite = new SqliteStore(join(dir, 'store.sqlite'));
    const store = new StoreService();
    store.attachForTests(sqlite);
    const events = new EventsService();
    events.attachForTests(sqlite);

    const agents = new AgentsService(store);
    agents.registerPackForTests(
      defineAgentPack({
        manifest: {
          id: 'needs-google',
          name: 'Needs Google',
          version: '1',
          description: 'x',
          rolePrompt: 'x',
          requires: {
            connections: [{ provider: 'google', scopes: ['openid'] }],
          },
        },
      }),
    );

    writeSecrets(appHome, {
      google: {
        clientId: 'cid',
        clientSecret: 'csecret',
        refreshToken: 'refresh-token-value',
      },
    });
    chmodSync(join(appHome, 'secrets.json'), 0o600);

    const google = new GoogleConnectionProvider({
      appHome,
      createOAuthClient: () => ({ setCredentials: jest.fn() }) as unknown as OAuth2Client,
      refreshAccessToken: async () => {
        throw new InvalidGrantError();
      },
    });

    const instancesStub: Pick<IInstancesService, 'transitionState'> = {
      transitionState: (id, state: InstanceState) => {
        const doc = store.patch(INSTANCES_COLLECTION, id, { state });
        return toInstanceRecord(doc);
      },
    };
    const connections = new ConnectionsService(
      store,
      agents,
      instancesStub as IInstancesService,
    );
    connections.configureForTests({ appHome, google });

    store.put('connections', {
      id: 'google',
      provider: 'google',
      status: 'connected',
      grantedScopes: ['openid', 'https://www.googleapis.com/auth/gmail.send'],
    });

    store.put('instances', {
      id: 'inst-1',
      workspaceId: 'ws-1',
      kindId: 'needs-google',
      settings: {},
      state: { status: 'idle' },
      profile: {},
      budgetCounters: {},
    });

    await expect(
      connections.getClient('google', ['openid']),
    ).rejects.toBeInstanceOf(InvalidGrantError);

    const instance = store.get('instances', 'inst-1');
    expect(instance?.state).toEqual({
      status: 'waiting',
      reason: 'reconnect',
      detail:
        'Reconnect your Google account for the scopes your packs need',
    });
    expect(store.get('connections', 'google')?.status).toBe('reconnect_needed');

    sqlite.close();
    rmSync(dir, { recursive: true, force: true });
  });
});