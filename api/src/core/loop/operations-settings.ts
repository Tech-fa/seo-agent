import type { IStoreService } from '../store/store.service.interface';
import {
  PLATFORM_CONFIG_COLLECTION,
  PLATFORM_CONFIG_ID,
} from './loop.types';
import { readPlatformLoopConfig, writePlatformLoopConfig } from './loop-settings';

export const DEFAULT_LAUNCH_AGENT_LABEL = 'local.agent-platform';

export interface PlatformOperationsConfig {
  launchAgentLabel: string;
  lastStoreBackupAt?: string;
}

export function readPlatformOperationsConfig(
  store: IStoreService,
): PlatformOperationsConfig {
  readPlatformLoopConfig(store);
  const doc = store.get(PLATFORM_CONFIG_COLLECTION, PLATFORM_CONFIG_ID);
  const label =
    typeof doc?.launchAgentLabel === 'string' && doc.launchAgentLabel.trim()
      ? doc.launchAgentLabel.trim()
      : DEFAULT_LAUNCH_AGENT_LABEL;
  const lastStoreBackupAt =
    typeof doc?.lastStoreBackupAt === 'string'
      ? doc.lastStoreBackupAt
      : undefined;
  return { launchAgentLabel: label, lastStoreBackupAt };
}

export function writePlatformOperationsConfig(
  store: IStoreService,
  patch: Partial<PlatformOperationsConfig>,
): PlatformOperationsConfig {
  writePlatformLoopConfig(store, {});
  const current = readPlatformOperationsConfig(store);
  const next = { ...current, ...patch };
  store.patch(PLATFORM_CONFIG_COLLECTION, PLATFORM_CONFIG_ID, {
    launchAgentLabel: next.launchAgentLabel,
    lastStoreBackupAt: next.lastStoreBackupAt,
  });
  return next;
}