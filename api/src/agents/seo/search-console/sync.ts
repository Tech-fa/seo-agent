import type { PackJobContext } from '../../../core/sdk';
import { connectedGoogleAccountLabel } from './google-account';
import { matchSearchConsoleProperty } from './property-match';
import { pullSearchAnalytics, createGoogleSearchConsoleClient } from './pull';
import { getPullState, putPullState, shouldPullToday } from './rankings-store';
import { localDayKey } from './dates';
import { getTotalsState } from './totals';

const INSTANCES_COLLECTION = 'instances';

function profileDomain(doc: Record<string, unknown> | null): string | null {
  const profile = doc?.profile as
    | Record<string, { value?: unknown }>
    | undefined;
  const value = profile?.domain?.value;
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function settingsForceRefresh(settings: unknown): boolean {
  if (!settings || typeof settings !== 'object') {
    return false;
  }
  const flag = (settings as { searchConsoleForceRefresh?: unknown })
    .searchConsoleForceRefresh;
  return flag === true;
}

async function clearForceRefresh(
  store: PackJobContext['store'],
  instanceId: string,
  settings: Record<string, unknown>,
): Promise<void> {
  if (!settingsForceRefresh(settings)) {
    return;
  }
  store.patch(INSTANCES_COLLECTION, instanceId, {
    settings: { ...settings, searchConsoleForceRefresh: false },
  });
}

export async function runSearchConsoleJob(ctx: PackJobContext): Promise<void> {
  if (!ctx.connections || !ctx.instances) {
    return;
  }
  const client = await createGoogleSearchConsoleClient(ctx.connections);
  const sites = await client.listSites();

  const seoInstances = ctx.store.find(INSTANCES_COLLECTION, {
    filters: [
      { path: 'kindId', op: 'eq', value: 'seo' },
      { path: 'state.status', op: 'neq', value: 'archived' },
    ],
  });

  for (const raw of seoInstances) {
    const instanceId = String(raw.id);
    const workspaceId = String(raw.workspaceId ?? '');
    const settings = (raw.settings ?? {}) as Record<string, unknown>;
    const domain = profileDomain(raw);
    if (!domain) {
      continue;
    }

    const property =
      (typeof settings.searchConsoleProperty === 'string' &&
      settings.searchConsoleProperty.length > 0
        ? settings.searchConsoleProperty
        : null) ?? matchSearchConsoleProperty(domain, sites);

    if (!property) {
      const account = await connectedGoogleAccountLabel(ctx.connections);
      const instance = ctx.instances.get(instanceId);
      if (instance && instance.state.status !== 'waiting') {
        ctx.instances.transitionState(instanceId, {
          status: 'waiting',
          reason: 'no_property',
          detail: `Grant Search Console access for ${domain} in ${account}.`,
        });
      }
      continue;
    }

    if (settings.searchConsoleProperty !== property) {
      ctx.store.patch(INSTANCES_COLLECTION, instanceId, {
        settings: { ...settings, searchConsoleProperty: property },
      });
    }

    const state = getPullState(ctx.store, instanceId);
    const now = new Date();
    const force = settingsForceRefresh(settings);
    // Without totals this is the first run after an update, which cannot wait a day.
    const hasTotals = getTotalsState(ctx.store, instanceId) !== null;
    if (hasTotals && !shouldPullToday(state, now, force)) {
      continue;
    }

    const { dataThrough } = await pullSearchAnalytics(client, ctx.store, {
      instanceId,
      workspaceId,
      siteUrl: property,
      now,
    });

    putPullState(ctx.store, instanceId, workspaceId, {
      property,
      dataThrough,
      lastPullAt: now.toISOString(),
      lastPullLocalDay: localDayKey(now),
    });

    await clearForceRefresh(ctx.store, instanceId, settings);

    const waiting = ctx.instances.get(instanceId);
    if (
      waiting?.state.status === 'waiting' &&
      waiting.state.reason === 'no_property'
    ) {
      ctx.instances.transitionState(instanceId, { status: 'idle' });
    }
  }
}