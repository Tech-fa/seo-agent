import type { IStoreService } from '../../../core/sdk';
import { normalizeComparableUrl } from '../index-coverage/url-normalize';
import { putUrlRow } from '../url-rows';
import { SEO_INDEX_STATE_COLLECTION } from './types';

/** Keeps the latest inspection of a URL in its full form, for each agent. Returns the time stored with it. */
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
  const url = normalizeComparableUrl(input.url) ?? input.url;
  putUrlRow(store, SEO_INDEX_STATE_COLLECTION, { ...input, url, inspectedAt });
  return inspectedAt;
}
