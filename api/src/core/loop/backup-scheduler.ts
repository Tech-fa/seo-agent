import {
  runDailyStoreBackup,
  shouldRunDailyStoreBackup,
} from '../store/store-backup';
import { resolveAppHome } from '../../config/app.config';
import type { IStoreService } from '../store/store.service.interface';
import {
  readPlatformOperationsConfig,
  writePlatformOperationsConfig,
} from './operations-settings';

export function maybeRunScheduledStoreBackup(
  store: IStoreService,
  nowMs: number,
): void {
  const ops = readPlatformOperationsConfig(store);
  if (!shouldRunDailyStoreBackup(ops.lastStoreBackupAt, nowMs)) {
    return;
  }
  const appHome = resolveAppHome();
  const result = runDailyStoreBackup(appHome, nowMs);
  if (result.ran) {
    writePlatformOperationsConfig(store, {
      lastStoreBackupAt: new Date(nowMs).toISOString(),
    });
  }
}