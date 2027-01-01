import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentsService } from '../agents/agents.service';
import { patchPlatformMailSettings, readPlatformMailSettings } from '../mail/platform-mail-settings';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import { ConnectionsService } from './connections.service';

describe('address of the connected Google account', () => {
  let store: StoreService;
  let connections: ConnectionsService;
  let finishConnecting: (tokens: { refreshToken: string; grantedScopes: string[] }) => void;

  beforeEach(() => {
    store = new StoreService();
    store.attachForTests(new SqliteStore(':memory:'));
    patchPlatformMailSettings(store, { connectedGoogleEmail: 'old@example.com' });
    connections = new ConnectionsService(store, new AgentsService(store), {} as never);
    const waitForTokens = new Promise<{ refreshToken: string; grantedScopes: string[] }>(
      (resolve) => (finishConnecting = resolve),
    );
    connections.configureForTests({
      appHome: mkdtempSync(join(tmpdir(), 'account-email-')),
      google: {
        clearTokens: () => {},
        startConnectFlow: async () => ({ authorizationUrl: 'url', waitForTokens }),
      } as never,
    });
  });

  it('is forgotten when the account is disconnected', () => {
    connections.disconnect('google');

    expect(readPlatformMailSettings(store).connectedGoogleEmail).toBeUndefined();
  });

  it('is forgotten when an account is connected, as it can be another one', async () => {
    await connections.connect('google');
    finishConnecting({ refreshToken: 't', grantedScopes: [] });
    await new Promise((resolve) => setImmediate(resolve));

    expect(readPlatformMailSettings(store).connectedGoogleEmail).toBeUndefined();
  });
});
