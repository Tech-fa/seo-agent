import type { IStoreService, PackJobContext } from '../../../core/sdk';
import { findUncrawledChangedPages } from '../evaluator/uncrawled-pages';
import { runForEachAgent, type AgentJob } from '../search-console/agent-jobs';
import { localDayKey } from '../search-console/dates';
import { isPropertyRefused } from '../search-console/google-errors';
import { tellPropertyRefused } from '../search-console/property-access';
import { createGoogleSearchConsoleClient } from '../search-console/pull';
import {
  canInspectUrl,
  recordInspectCall,
} from '../search-console/inspect-quota';
import { storeInspection } from '../search-console/index-state';
import { getPullState } from '../search-console/rankings-store';
import {
  SEO_INDEX_STATE_COLLECTION,
  WEBMASTERS_SCOPE,
  type SearchConsoleClient,
} from '../search-console/types';
import { getUrlRow } from '../url-rows';
import { advanceIndexingFollowups, type InspectUrlFn } from './request-indexing';
import { submitStaleSitemapsForInstance } from './sitemap-submit';

const INSTANCES_COLLECTION = 'instances';

interface AgentInspections {
  instanceId: string;
  siteUrl: string;
  inspectUrl: InspectUrlFn;
}

export async function runIndexFollowupsJob(ctx: PackJobContext): Promise<void> {
  await runInspectionJob(ctx, 'index-followups', async ({ instanceId, inspectUrl }) => {
    await advanceIndexingFollowups(ctx.store, instanceId, inspectUrl);
  });
}

/** Google tells the latest crawl only, so the first one after a change is missed without a daily look. */
export async function runChangedPageInspectionsJob(ctx: PackJobContext): Promise<void> {
  const missing = ctx.connections?.missingConnections([
    { provider: 'google', scopes: [WEBMASTERS_SCOPE] },
  ]);
  if (missing?.length) {
    return;
  }
  await runInspectionJob(ctx, 'changed-page-inspections', (agent) =>
    inspectUncrawledChangedPages(ctx.store, agent),
  );
}

async function inspectUncrawledChangedPages(
  store: IStoreService,
  { instanceId, siteUrl, inspectUrl }: AgentInspections,
): Promise<void> {
  const today = localDayKey(new Date());
  let refusal: unknown;
  for (const url of findUncrawledChangedPages(store, instanceId)) {
    // Jobs also run at each start of the app.
    const inspectedAt = getUrlRow(store, SEO_INDEX_STATE_COLLECTION, instanceId, url)?.inspectedAt;
    if (inspectedAt && localDayKey(new Date(String(inspectedAt))) === today) {
      continue;
    }
    try {
      const { refused: quotaUsedUp } = await inspectUrl(url);
      if (quotaUsedUp) {
        break;
      }
    } catch (cause) {
      // A page that Google refuses must not hold up the others. Any other error would hit them too.
      if (!isPropertyRefused(cause, siteUrl, [])) {
        throw cause;
      }
      refusal ??= cause;
    }
  }
  if (refusal) {
    throw refusal;
  }
}

/** Gives each agent that has a property a way to inspect pages within its daily quota. */
async function runInspectionJob(
  ctx: PackJobContext,
  job: AgentJob,
  run: (agent: AgentInspections) => Promise<void>,
): Promise<void> {
  const { store, connections, instances } = ctx;
  if (!connections) {
    return;
  }
  await runForEachAgent(store, job, async (agent) => {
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
      const inspectUrl: InspectUrlFn = async (url) => {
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
      };
      await run({ instanceId, siteUrl, inspectUrl });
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