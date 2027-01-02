import type { IStoreService, StoreDocument } from '../../core/sdk';

function oldRowId(url: string): string {
  return Buffer.from(url).toString('base64url');
}

function rowId(instanceId: string, url: string): string {
  return `${instanceId}:${oldRowId(url)}`;
}

/** The row an agent keeps for a URL, also when it was stored while the id was made of the URL alone. */
export function getUrlRow(
  store: IStoreService,
  collection: string,
  instanceId: string,
  url: string,
): StoreDocument | null {
  const row = store.get(collection, rowId(instanceId, url));
  if (row) {
    return row;
  }
  const old = store.get(collection, oldRowId(url));
  return old?.instanceId === instanceId ? old : null;
}

/** Stores the one row an agent keeps for a URL, in place of the earlier one. Returns its id. */
export function putUrlRow(
  store: IStoreService,
  collection: string,
  row: { instanceId: string; workspaceId: string; url: string; [field: string]: unknown },
): string {
  const id = rowId(row.instanceId, row.url);
  store.transaction((tx) => {
    const earlier = getUrlRow(tx, collection, row.instanceId, row.url);
    if (earlier && earlier.id !== id) {
      tx.delete(collection, earlier.id);
    }
    tx.put(collection, { ...row, id });
  });
  return id;
}
