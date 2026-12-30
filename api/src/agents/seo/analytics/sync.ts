import type { IStoreService, PackJobContext } from '../../../core/sdk';
import { localDayKey } from '../search-console/dates';
import { shouldPullToday } from '../search-console/rankings-store';
import { suggestGa4Property } from './property-match';
import { pullGa4Analytics } from './pull';
import { getAnalyticsPullState, putAnalyticsPullState } from './analytics-store';
import { createGa4Client } from './ga4-client';
import { checkKeyEvents, recordNoProperty } from './key-event-check';
import type { Ga4Client } from './types';

const INSTANCES_COLLECTION = 'instances';

function profileDomain(doc: Record<string, unknown> | null): string | null {
  const profile = doc?.profile as
    | Record<string, { value?: unknown }>
    | undefined;
  const value = profile?.domain?.value;
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export async function runGa4AnalyticsJob(ctx: PackJobContext): Promise<void> {
  if (!ctx.connections) {
    return;
  }
  await syncGa4Analytics(ctx.store, createGa4Client(ctx.connections));
}

export async function syncGa4Analytics(
  store: IStoreService,
  client: Ga4Client,
): Promise<void> {
  const seoInstances = store.find(INSTANCES_COLLECTION, {
    filters: [
      { path: 'kindId', op: 'eq', value: 'seo' },
      { path: 'state.status', op: 'neq', value: 'archived' },
    ],
  });

  // Before asking Google anything: without a connected account the first
  // question fails, and every site should still hear why it is not checked.
  for (const raw of seoInstances) {
    const settings = raw.settings as { ga4Property?: unknown } | undefined;
    if (!settings?.ga4Property) {
      recordNoProperty(
        store,
        { workspaceId: String(raw.workspaceId ?? ''), instanceId: raw.id },
        new Date(),
      );
    }
  }

  for (const raw of seoInstances) {
    const instanceId = String(raw.id);
    const workspaceId = String(raw.workspaceId ?? '');
    const settings = (raw.settings ?? {}) as Record<string, unknown>;
    const domain = profileDomain(raw);
    if (!domain) {
      continue;
    }

    let property =
      typeof settings.ga4Property === 'string' && settings.ga4Property.length > 0
        ? settings.ga4Property
        : null;

    if (!property) {
      const summaries = await client.listAccountSummaries();
      property = suggestGa4Property(domain, summaries);
      if (property) {
        store.patch(INSTANCES_COLLECTION, instanceId, {
          settings: { ...settings, ga4Property: property },
        });
      }
    }

    if (!property) {
      continue;
    }

    const now = new Date();
    await checkKeyEvents(client, store, {
      workspaceId,
      instanceId,
      property,
      now,
    });

    const state = getAnalyticsPullState(store, instanceId);
    if (!shouldPullToday(state, now, false)) {
      continue;
    }

    const { dataThrough } = await pullGa4Analytics(client, store, {
      instanceId,
      workspaceId,
      property,
      domainValue: domain,
      now,
    });

    putAnalyticsPullState(store, instanceId, workspaceId, {
      property,
      dataThrough,
      lastPullAt: now.toISOString(),
      lastPullLocalDay: localDayKey(now),
    });
  }
}
