import type { IStoreService } from '../../../core/sdk';
import { putUrlRow } from '../url-rows';
import { SEO_INDEX_STATE_COLLECTION } from './types';

/** Keeps the latest inspection of a URL, for each agent. Returns the time stored with it. */
export function storeInspection(
  store: IStoreService,
  input: {
    workspaceId: string;
    instanceId: string;
    url: string;
    siteUrl: string;
    inspection: unknown;
  },
): string {
  const inspectedAt = new Date().toISOString();
  putUrlRow(store, SEO_INDEX_STATE_COLLECTION, { ...input, inspectedAt });
  return inspectedAt;
}
