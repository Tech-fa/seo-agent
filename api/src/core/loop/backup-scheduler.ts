import {
  pruneStoreBackups,
  runDailyStoreBackup,
  shouldRunDailyStoreBackup,
} from '../store/store-backup';
import { resolveAppHome } from '../../config/app.config';
import type { LoggingService } from '../../logging/logging.service';
import type { IStoreService } from '../store/store.service.interface';
import {
  readPlatformOperationsConfig,
  writePlatformOperationsConfig,
} from './operations-settings';

const RETRY_AFTER_FAILURE_MS = 60 * 60 * 1000;

export class StoreBackupScheduler {
  private retryAtMs = 0;

  constructor(
    private readonly store: IStoreService,
    private readonly logging: Pick<LoggingService, 'logError'>,
  ) {}

  /** Never throws: the scheduler tick runs in a timer, where an error ends the app. */
  runIfDue(nowMs: number): void {
    if (nowMs < this.retryAtMs) {
      return;
    }
    try {
      const { lastStoreBackupAt } = readPlatformOperationsConfig(this.store);
      if (!shouldRunDailyStoreBackup(lastStoreBackupAt, nowMs)) {
        return;
      }
      const appHome = resolveAppHome();
      if (runDailyStoreBackup(appHome, nowMs).ran) {
        writePlatformOperationsConfig(this.store, {
          lastStoreBackupAt: new Date(nowMs).toISOString(),
        });
        pruneStoreBackups(appHome);
      }
    } catch (error) {
      this.retryAtMs = nowMs + RETRY_AFTER_FAILURE_MS;
      const cause = error as Error;
      this.logging.logError(`Problem with the daily store backup: ${cause.message}`, cause);
    }
  }
}
