import type { PackJobContext } from '../../../core/sdk';
import { connectedGoogleAccountLabel } from './google-account';
import { matchSearchConsoleProperty } from './property-match';
import { pullSearchAnalytics, createGoogleSearchConsoleClient } from './pull';
import { pullSearchBreakdowns, type BreakdownPullInput } from './breakdowns';
import { getPullState, putPullState, shouldPullToday } from './rankings-store';
import { localDayKey } from './dates';
import { getTotalsState } from './totals';
import type { SearchConsoleClient } from './types';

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
  const pulled: BreakdownPullInput[] = [];
  try {
    await runMainPulls(ctx, ctx.connections, ctx.instances, client, pulled);
  } finally {
    // Last, because they take minutes at first and must not hold up a main pull.
    for (const input of pulled) {
      await pullSearchBreakdowns(input);
    }
  }
}

/** Adds each agent whose main pull is stored to `pulled`. */
async function runMainPulls(
  ctx: PackJobContext,
  connections: NonNullable<PackJobContext['connections']>,
  instances: NonNullable<PackJobContext['instances']>,
  client: SearchConsoleClient,
  pulled: BreakdownPullInput[],
): Promise<void> {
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
      const account = await connectedGoogleAccountLabel(connections);
      const instance = instances.get(instanceId);
      if (instance && instance.state.status !== 'waiting') {
        instances.transitionState(instanceId, {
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
    if (state.property === property && hasTotals && !shouldPullToday(state, now, force)) {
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
      propertyChangedAt:
        state.property && state.property !== property
          ? now.toISOString()
          : state.propertyChangedAt,
      dataThrough,
      lastPullAt: now.toISOString(),
      lastPullLocalDay: localDayKey(now),
    });

    pulled.push({
      client,
      store: ctx.store,
      instanceId,
      workspaceId,
      siteUrl: property,
      dataThrough,
    });

    await clearForceRefresh(ctx.store, instanceId, settings);

    const waiting = instances.get(instanceId);
    if (
      waiting?.state.status === 'waiting' &&
      waiting.state.reason === 'no_property'
    ) {
      instances.transitionState(instanceId, { status: 'idle' });
    }
  }
}