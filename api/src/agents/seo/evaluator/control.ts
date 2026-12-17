import type { IStoreService } from '../../../core/sdk';
import { SEO_RANKINGS_COLLECTION } from '../search-console/types';

const CHANGES_COLLECTION = 'changes';
import { aggregateRankingsRows } from './metrics';

/** Pages with any pushed change overlapping baseline or window are excluded from control (D2). */
export function pagesExcludedFromControl(params: {
  store: IStoreService;
  workspaceId: string;
  baselineStart: string;
  baselineEnd: string;
  windowStart: string;
  windowEnd: string;
}): Set<string> {
  const excluded = new Set<string>();
  const changes = params.store
    .find(CHANGES_COLLECTION, {
      workspaceId: params.workspaceId,
      limit: 5000,
    })
    .filter((change) => change.pushed === true);
  for (const change of changes) {
    const targets = Array.isArray(change.targets)
      ? change.targets.map(String)
      : [];
    const recorded = String(change.recordedAt ?? '').slice(0, 10);
    const window = change.window as { startAt?: string; endAt?: string } | undefined;
    const changeStart = window?.startAt?.slice(0, 10) ?? recorded;
    const changeEnd = window?.endAt?.slice(0, 10) ?? '9999-12-31';
    const overlapsBaseline =
      changeStart <= params.baselineEnd && changeEnd >= params.baselineStart;
    const overlapsWindow =
      changeStart <= params.windowEnd && changeEnd >= params.windowStart;
    if (!overlapsBaseline && !overlapsWindow) {
      continue;
    }
    for (const target of targets) {
      if (target.startsWith('http')) {
        excluded.add(target);
      }
    }
  }
  return excluded;
}

export function controlTotalsForRange(params: {
  store: IStoreService;
  instanceId: string;
  startDate: string;
  endDate: string;
  excludePages: Set<string>;
}): ReturnType<typeof aggregateRankingsRows> {
  const rows = params.store.find(SEO_RANKINGS_COLLECTION, {
    instanceId: params.instanceId,
    filters: [
      { path: 'date', op: 'gte', value: params.startDate },
      { path: 'date', op: 'lte', value: params.endDate },
    ],
    limit: 5000,
  });
  const filtered = rows.filter((row) => {
    const page = String(row.page ?? '');
    return page && !params.excludePages.has(page);
  });
  return aggregateRankingsRows(
    filtered as Array<{
      clicks?: unknown;
      impressions?: unknown;
      position?: unknown;
    }>,
  );
}