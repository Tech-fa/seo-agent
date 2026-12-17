import type { PackJobContext } from '../../../core/sdk';
import { createGoogleSearchConsoleClient } from '../search-console/pull';
import {
  canInspectUrl,
  recordInspectCall,
} from '../search-console/inspect-quota';
import { SEO_INDEX_STATE_COLLECTION } from '../search-console/types';
import { getPullState } from '../search-console/rankings-store';
import { advanceIndexingFollowups } from './request-indexing';
import { submitStaleSitemapsForInstance } from './sitemap-submit';

const INSTANCES_COLLECTION = 'instances';

export async function runIndexFollowupsJob(ctx: PackJobContext): Promise<void> {
  const seoInstances = ctx.store.find(INSTANCES_COLLECTION, {
    filters: [
      { path: 'kindId', op: 'eq', value: 'seo' },
      { path: 'state.status', op: 'neq', value: 'archived' },
    ],
  });

  for (const raw of seoInstances) {
    const instanceId = String(raw.id);
    if (!ctx.connections) {
      continue;
    }
    const settings = (raw.settings ?? {}) as { searchConsoleProperty?: string };
    const siteUrl =
      settings.searchConsoleProperty ??
      getPullState(ctx.store, instanceId).property;
    if (!siteUrl) {
      continue;
    }
    const client = await createGoogleSearchConsoleClient(ctx.connections);
    const workspaceId = String(raw.workspaceId ?? '');

    await advanceIndexingFollowups(
      ctx.store,
      instanceId,
      async (url) => {
        if (!canInspectUrl(ctx.store, instanceId)) {
          return {
            inspectedAt: new Date().toISOString(),
            inspection: {},
            refused: true,
          };
        }
        const inspection = await client.inspectUrl(siteUrl, url);
        recordInspectCall(ctx.store, instanceId, workspaceId);
        const inspectedAt = new Date().toISOString();
        const id = Buffer.from(url).toString('base64url');
        ctx.store.put(SEO_INDEX_STATE_COLLECTION, {
          id,
          workspaceId,
          instanceId,
          url,
          siteUrl,
          inspectedAt,
          inspection,
        });
        return { inspectedAt, inspection };
      },
    );
  }
}

export async function runSitemapStaleSubmitJob(
  ctx: PackJobContext,
): Promise<void> {
  const seoInstances = ctx.store.find(INSTANCES_COLLECTION, {
    filters: [
      { path: 'kindId', op: 'eq', value: 'seo' },
      { path: 'state.status', op: 'neq', value: 'archived' },
    ],
  });

  for (const raw of seoInstances) {
    const instanceId = String(raw.id);
    const workspaceId = String(raw.workspaceId ?? '');
    await submitStaleSitemapsForInstance({
      ...ctx,
      instanceId,
      workspaceId,
    });
  }
}