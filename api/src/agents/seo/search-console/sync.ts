import type {
  IConnectionsService,
  IInstancesService,
  IStoreService,
  PackJobContext,
  StoreDocument,
} from '../../../core/sdk';
import { runForEachAgent } from './agent-jobs';
import { isPropertyRefused } from './google-errors';
import { NO_PROPERTY_REASON, tellPropertyRefused, waitForPropertyAccess } from './property-access';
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

interface GoogleAccess {
  client: SearchConsoleClient;
  sites: string[];
}

interface PullDeps extends GoogleAccess {
  store: IStoreService;
  connections: IConnectionsService;
  instances: IInstancesService;
}

async function openGoogle(connections: IConnectionsService): Promise<GoogleAccess> {
  const client = await createGoogleSearchConsoleClient(connections);
  return { client, sites: await client.listSites() };
}

export async function runSearchConsoleJob(ctx: PackJobContext): Promise<void> {
  const { store, connections, instances } = ctx;
  if (!connections || !instances) {
    return;
  }
  let google: Promise<GoogleAccess> | undefined;
  const pulled: BreakdownPullInput[] = [];
  try {
    await runForEachAgent(store, 'search-console-pull', async (agent) => {
      const domain = profileDomain(agent);
      if (!domain) {
        return;
      }
      // Asked once. When it fails, every agent gets the error.
      google ??= openGoogle(connections);
      const input = await pullAgent({ store, connections, instances, ...(await google) }, agent, domain);
      if (input) {
        pulled.push(input);
      }
    });
  } finally {
    // Last, because they take minutes at first and must not hold up a main pull.
    for (const input of pulled) {
      await pullSearchBreakdowns(input);
    }
  }
}

/** Returns what the breakdowns need, or null when nothing was pulled. */
async function pullAgent(
  { store, connections, instances, client, sites }: PullDeps,
  agent: StoreDocument,
  domain: string,
): Promise<BreakdownPullInput | null> {
  const instanceId = agent.id;
  const workspaceId = String(agent.workspaceId ?? '');
  const settings = (agent.settings ?? {}) as Record<string, unknown>;

  const property =
    (typeof settings.searchConsoleProperty === 'string' &&
    settings.searchConsoleProperty.length > 0
      ? settings.searchConsoleProperty
      : null) ?? matchSearchConsoleProperty(domain, sites);

  if (!property) {
    await waitForPropertyAccess(
      connections,
      instances,
      instanceId,
      (account) => `Grant Search Console access for ${domain} in ${account}.`,
    );
    return null;
  }

  if (settings.searchConsoleProperty !== property) {
    store.patch(INSTANCES_COLLECTION, instanceId, {
      settings: { ...settings, searchConsoleProperty: property },
    });
  }

  const state = getPullState(store, instanceId);
  const now = new Date();
  const force = settingsForceRefresh(settings);
  // Without totals this is the first run after an update, which cannot wait a day.
  const hasTotals = getTotalsState(store, instanceId) !== null;
  if (state.property === property && hasTotals && !shouldPullToday(state, now, force)) {
    return null;
  }

  let dataThrough: string;
  try {
    ({ dataThrough } = await pullSearchAnalytics(client, store, {
      instanceId,
      workspaceId,
      siteUrl: property,
      now,
    }));
  } catch (cause) {
    if (isPropertyRefused(cause, property, sites)) {
      await tellPropertyRefused(connections, instances, instanceId, property);
    }
    throw cause;
  }

  putPullState(store, instanceId, workspaceId, {
    property,
    propertyChangedAt:
      state.property && state.property !== property
        ? now.toISOString()
        : state.propertyChangedAt,
    dataThrough,
    lastPullAt: now.toISOString(),
    lastPullLocalDay: localDayKey(now),
  });

  await clearForceRefresh(store, instanceId, settings);

  const waiting = instances.get(instanceId);
  if (
    waiting?.state.status === 'waiting' &&
    waiting.state.reason === NO_PROPERTY_REASON
  ) {
    instances.transitionState(instanceId, { status: 'idle' });
  }
  return { client, store, instanceId, workspaceId, siteUrl: property, dataThrough };
}
