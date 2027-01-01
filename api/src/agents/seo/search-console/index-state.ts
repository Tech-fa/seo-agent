import type { IStoreService } from '../../../core/sdk';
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
  const urlId = Buffer.from(input.url).toString('base64url');
  // Before SE-153 the id was made of the URL alone.
  if (store.get(SEO_INDEX_STATE_COLLECTION, urlId)?.instanceId === input.instanceId) {
    store.delete(SEO_INDEX_STATE_COLLECTION, urlId);
  }
  store.put(SEO_INDEX_STATE_COLLECTION, {
    id: `${input.instanceId}:${urlId}`,
    ...input,
    inspectedAt,
  });
  return inspectedAt;
}
