import type { IStoreService } from '../../../core/sdk';
import { localDayKey } from './dates';
import { MAX_URL_INSPECTIONS_PER_DAY } from './types';

export const SEO_INSPECT_QUOTA_COLLECTION = 'seo_inspect_quota' as const;

export function inspectQuotaDocId(instanceId: string, day: string): string {
  return `${instanceId}:${day}`;
}

export function getInspectCountToday(
  store: IStoreService,
  instanceId: string,
  now = new Date(),
): number {
  const id = inspectQuotaDocId(instanceId, localDayKey(now));
  const doc = store.get(SEO_INSPECT_QUOTA_COLLECTION, id);
  const count = doc?.count;
  return typeof count === 'number' ? count : 0;
}

export function canInspectUrl(
  store: IStoreService,
  instanceId: string,
  now = new Date(),
): boolean {
  return getInspectCountToday(store, instanceId, now) < MAX_URL_INSPECTIONS_PER_DAY;
}

export function recordInspectCall(
  store: IStoreService,
  instanceId: string,
  workspaceId: string,
  now = new Date(),
): number {
  const day = localDayKey(now);
  const id = inspectQuotaDocId(instanceId, day);
  const current = getInspectCountToday(store, instanceId, now);
  if (current >= MAX_URL_INSPECTIONS_PER_DAY) {
    return current;
  }
  const next = current + 1;
  store.put(SEO_INSPECT_QUOTA_COLLECTION, {
    id,
    workspaceId,
    instanceId,
    localDay: day,
    count: next,
  });
  return next;
}