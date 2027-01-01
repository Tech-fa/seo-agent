import { patchPlatformMailSettings, readPlatformMailSettings } from '../mail/platform-mail-settings';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import { readPlatformLoopConfig, writePlatformLoopConfig } from './loop-settings';

describe('loop settings', () => {
  it('keeps the mail settings in the same document, as every start of the app writes the loop settings', () => {
    const store = new StoreService();
    store.attachForTests(new SqliteStore(':memory:'));
    patchPlatformMailSettings(store, { alertEmail: 'owner@example.com' });

    writePlatformLoopConfig(store, { passTimeoutMinutes: 45 });

    expect(readPlatformMailSettings(store).alertEmail).toBe('owner@example.com');
    expect(readPlatformLoopConfig(store).passTimeoutMinutes).toBe(45);
  });
});
