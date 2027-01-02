import type { PackJobContext } from '../../../core/sdk';
import { runForEachAgent } from '../search-console/agent-jobs';
import { isPropertyRefused } from '../search-console/google-errors';
import { tellPropertyRefused } from '../search-console/property-access';
import { createGoogleSearchConsoleClient } from '../search-console/pull';
import {
  canInspectUrl,
  recordInspectCall,
} from '../search-console/inspect-quota';
import { storeInspection } from '../search-console/index-state';
import { getPullState } from '../search-console/rankings-store';
import type { SearchConsoleClient } from '../search-console/types';
import { advanceIndexingFollowups } from './request-indexing';
import { submitStaleSitemapsForInstance } from './sitemap-submit';

const INSTANCES_COLLECTION = 'instances';

export async function runIndexFollowupsJob(ctx: PackJobContext): Promise<void> {
  const { store, connections, instances } = ctx;
  if (!connections) {
    return;
  }
  await runForEachAgent(store, 'index-followups', async (agent) => {
    const instanceId = agent.id;
    const settings = (agent.settings ?? {}) as { searchConsoleProperty?: string };
    const siteUrl =
      settings.searchConsoleProperty ?? getPullState(store, instanceId).property;
    if (!siteUrl) {
      return;
    }
    const client = await createGoogleSearchConsoleClient(connections);
    const workspaceId = String(agent.workspaceId ?? '');

    try {
      await advanceIndexingFollowups(store, instanceId, async (url) => {
        if (!canInspectUrl(store, instanceId)) {
          return {
            inspectedAt: new Date().toISOString(),
            inspection: {},
            refused: true,
          };
        }
        const inspection = await client.inspectUrl(siteUrl, url);
        recordInspectCall(store, instanceId, workspaceId);
        const inspectedAt = storeInspection(store, {
          workspaceId,
          instanceId,
          url,
          siteUrl,
          inspection,
        });
        return { inspectedAt, inspection };
      });
    } catch (cause) {
      if (instances && (await hasLostProperty(client, siteUrl, cause))) {
        await tellPropertyRefused(connections, instances, instanceId, siteUrl);
      }
      throw cause;
    }
  });
}

/** Google also refuses to inspect a page outside the property, so the list of properties decides. */
async function hasLostProperty(
  client: SearchConsoleClient,
  siteUrl: string,
  cause: unknown,
): Promise<boolean> {
  if (!isPropertyRefused(cause, siteUrl, [])) {
    return false;
  }
  try {
    return !(await client.listSites()).includes(siteUrl);
  } catch {
    // Not known. The daily pull asks Google for the property itself.
    return false;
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