import type { IStoreService } from '../../../core/sdk';
import { parseReferringDomainsFromLinksExport } from './links-parse';
import { SEO_LINKS_COLLECTION } from './types';

export interface LinksSnapshotRecord {
  id: string;
  instanceId: string;
  workspaceId: string;
  snapshotAt: string;
  domains: string[];
  exportText?: string;
}

export interface LinksDiffResult {
  previousSnapshotId: string | null;
  currentSnapshotId: string;
  newDomains: string[];
  lostDomains: string[];
}

export function diffReferringDomains(
  previousDomains: string[],
  currentDomains: string[],
): { newDomains: string[]; lostDomains: string[] } {
  const prev = new Set(previousDomains);
  const curr = new Set(currentDomains);
  const newDomains: string[] = [];
  const lostDomains: string[] = [];
  for (const domain of curr) {
    if (!prev.has(domain)) {
      newDomains.push(domain);
    }
  }
  for (const domain of prev) {
    if (!curr.has(domain)) {
      lostDomains.push(domain);
    }
  }
  newDomains.sort();
  lostDomains.sort();
  return { newDomains, lostDomains };
}

export function loadLinksSnapshots(
  store: IStoreService,
  instanceId: string,
): LinksSnapshotRecord[] {
  return store
    .find(SEO_LINKS_COLLECTION, {
      instanceId,
      sort: [{ path: 'snapshotAt', direction: 'desc' }],
      limit: 50,
    })
    .map((row) => row as unknown as LinksSnapshotRecord);
}

export function diffLatestLinkSnapshots(
  store: IStoreService,
  instanceId: string,
  options?: { compareToId?: string; currentId?: string },
): LinksDiffResult {
  const snapshots = loadLinksSnapshots(store, instanceId);
  if (snapshots.length === 0) {
    throw new Error('seo_links_empty');
  }
  const current =
    (options?.currentId
      ? snapshots.find((row) => row.id === options.currentId)
      : snapshots[0]) ?? snapshots[0]!;
  const previous =
    options?.compareToId != null
      ? snapshots.find((row) => row.id === options.compareToId) ?? null
      : snapshots.find((row) => row.id !== current.id) ?? null;
  const { newDomains, lostDomains } = diffReferringDomains(
    previous?.domains ?? [],
    current.domains,
  );
  return {
    previousSnapshotId: previous?.id ?? null,
    currentSnapshotId: current.id,
    newDomains,
    lostDomains,
  };
}

export function persistLinksSnapshot(input: {
  store: IStoreService;
  instanceId: string;
  workspaceId: string;
  exportText: string;
  snapshotAt?: string;
}): LinksSnapshotRecord {
  const domains = parseReferringDomainsFromLinksExport(input.exportText);
  const doc = input.store.put(SEO_LINKS_COLLECTION, {
    instanceId: input.instanceId,
    workspaceId: input.workspaceId,
    snapshotAt: input.snapshotAt ?? new Date().toISOString(),
    domains,
    exportText: input.exportText,
  });
  return doc as unknown as LinksSnapshotRecord;
}