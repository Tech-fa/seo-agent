import { EventsService } from '../../../core/store/events.service';
import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import {
  diffReferringDomains,
  persistLinksSnapshot,
  diffLatestLinkSnapshots,
} from './links-diff';

const EXPORT_A = `Site,Linking pages
alpha.example,12
beta.example,3
gamma.example,1
`;

const EXPORT_B = `Site,Linking pages
beta.example,4
gamma.example,1
delta.example,2
`;

describe('links diff (AC-1)', () => {
  it('lists new and lost referring domains between two exports', () => {
    const { newDomains, lostDomains } = diffReferringDomains(
      ['alpha.example', 'beta.example', 'gamma.example'],
      ['beta.example', 'delta.example', 'gamma.example'],
    );
    expect(newDomains).toEqual(['delta.example']);
    expect(lostDomains).toEqual(['alpha.example']);
  });

  it('persists snapshots and diffs from the store', () => {
    const backend = new SqliteStore(':memory:');
    const store = new StoreService();
    store.attachForTests(backend);
    const events = new EventsService();
    events.attachForTests(backend);
    const instanceId = 'inst-links';
    const workspaceId = 'ws-links';
    const older = persistLinksSnapshot({
      store,
      instanceId,
      workspaceId,
      exportText: EXPORT_A,
      snapshotAt: '2026-12-01T00:00:00.000Z',
    });
    const newer = persistLinksSnapshot({
      store,
      instanceId,
      workspaceId,
      exportText: EXPORT_B,
      snapshotAt: '2026-12-15T00:00:00.000Z',
    });
    const diff = diffLatestLinkSnapshots(store, instanceId, {
      currentId: newer.id,
      compareToId: older.id,
    });
    expect(diff.newDomains).toEqual(['delta.example']);
    expect(diff.lostDomains).toEqual(['alpha.example']);
    expect(diff.previousSnapshotId).toBe(older.id);
    expect(diff.currentSnapshotId).toBe(newer.id);
  });
});