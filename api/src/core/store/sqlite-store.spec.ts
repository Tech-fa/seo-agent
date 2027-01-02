import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SqliteStore } from './sqlite-store';

describe('SqliteStore (NFR-REL-01)', () => {
  let dbPath: string;
  let store: SqliteStore;

  beforeEach(() => {
    const dir = mkdtempSync(join(tmpdir(), 'sqlite-store-'));
    dbPath = join(dir, 'store.sqlite');
    store = new SqliteStore(dbPath);
  });

  afterEach(() => {
    store.close();
    rmSync(dbPath, { force: true });
  });

  it('AC-1: stores a new field without schema migration and finds by JSON path', () => {
    store.put('widgets', {
      workspaceId: 'ws-1',
      name: 'alpha',
      brandNewField: 'surprise',
    });

    const found = store.find('widgets', {
      filters: [{ path: 'brandNewField', op: 'eq', value: 'surprise' }],
    });

    expect(found).toHaveLength(1);
    expect(found[0]?.brandNewField).toBe('surprise');
    expect(found[0]?.name).toBe('alpha');
  });

  it('AC-2: rolls back all writes when a transaction throws', () => {
    expect(() => {
      store.transaction((tx) => {
        tx.put('rollback_test', { id: 'a', flag: 1 });
        tx.put('rollback_test', { id: 'b', flag: 2 });
        tx.put('rollback_test', { id: 'c', flag: 3 });
        throw new Error('abort');
      });
    }).toThrow('abort');

    expect(store.count('rollback_test')).toBe(0);
    expect(store.get('rollback_test', 'a')).toBeNull();
    expect(store.get('rollback_test', 'b')).toBeNull();
    expect(store.get('rollback_test', 'c')).toBeNull();
  });

  it('merges on patch', () => {
    store.put('items', { id: 'i1', workspaceId: 'w', nested: { a: 1, b: 2 } });
    const patched = store.patch('items', 'i1', { nested: { b: 3, c: 4 }, extra: true });
    expect(patched.nested).toEqual({ a: 1, b: 3, c: 4 });
    expect(patched.extra).toBe(true);
  });

  it('rejects invalid collection names', () => {
    expect(() => store.put('Bad_Name', { x: 1 })).toThrow(/Invalid collection name/);
  });

  it('reuses its statements when many documents are stored', () => {
    store.put('items', { id: 'i0', n: 0 });
    const prepare = jest.spyOn(store.getDatabase(), 'prepare');

    store.put('items', { id: 'i1', n: 1 });
    store.put('items', { id: 'i2', n: 2 });

    expect(prepare).not.toHaveBeenCalled();
    expect(store.get('items', 'i1')?.n).toBe(1);
    expect(store.get('items', 'i2')?.n).toBe(2);
  });

  it('finds documents with the same query before and after an index is created', () => {
    const query = { filters: [{ path: 'name', op: 'eq' as const, value: 'alpha' }] };
    store.put('items', { id: 'i1', name: 'alpha' });
    expect(store.find('items', query)).toHaveLength(1);

    store.ensureIndex('items', 'name');
    store.put('items', { id: 'i2', name: 'alpha' });

    expect(store.find('items', query).map((doc) => doc.id).sort()).toEqual(['i1', 'i2']);
  });

  it('stores in a collection again after the transaction that created it was rolled back', () => {
    expect(() => {
      store.transaction((tx) => {
        tx.put('items', { id: 'i1', n: 1 });
        throw new Error('abort');
      });
    }).toThrow('abort');

    store.put('items', { id: 'i1', n: 2 });

    expect(store.get('items', 'i1')?.n).toBe(2);
  });
});