import type { IStoreService } from '../store/store.service.interface';
import type { InstanceLoopMeta, PlatformLoopConfig } from './loop.types';
import {
  DEFAULT_PLATFORM_LOOP_CONFIG,
  PLATFORM_CONFIG_COLLECTION,
  PLATFORM_CONFIG_ID,
} from './loop.types';

export const DEFAULT_PASS_INTERVAL_MINUTES = 30;

export function readPlatformLoopConfig(
  store: IStoreService,
): PlatformLoopConfig {
  const doc = store.get(PLATFORM_CONFIG_COLLECTION, PLATFORM_CONFIG_ID);
  if (!doc) {
    return { ...DEFAULT_PLATFORM_LOOP_CONFIG };
  }
  return {
    maxConcurrentPasses:
      typeof doc.maxConcurrentPasses === 'number'
        ? doc.maxConcurrentPasses
        : DEFAULT_PLATFORM_LOOP_CONFIG.maxConcurrentPasses,
    passTimeoutMinutes:
      typeof doc.passTimeoutMinutes === 'number'
        ? doc.passTimeoutMinutes
        : DEFAULT_PLATFORM_LOOP_CONFIG.passTimeoutMinutes,
  };
}

export function writePlatformLoopConfig(
  store: IStoreService,
  config: Partial<PlatformLoopConfig>,
): PlatformLoopConfig {
  const current = readPlatformLoopConfig(store);
  const next = { ...current, ...config };
  store.put(PLATFORM_CONFIG_COLLECTION, {
    // Mail and operations settings live in the same document.
    ...store.get(PLATFORM_CONFIG_COLLECTION, PLATFORM_CONFIG_ID),
    id: PLATFORM_CONFIG_ID,
    ...next,
  });
  return next;
}

export function passIntervalMs(loop?: InstanceLoopMeta | null): number {
  const minutes = loop?.passIntervalMinutes ?? DEFAULT_PASS_INTERVAL_MINUTES;
  return minutes * 60_000;
}