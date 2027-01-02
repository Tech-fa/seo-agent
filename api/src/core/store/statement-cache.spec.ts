import Database from 'better-sqlite3';
import { StatementCache } from './statement-cache';

describe('StatementCache (SE-181)', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = new Database(':memory:');
  });

  afterEach(() => {
    db.close();
  });

  it('returns the same statement for the same SQL', () => {
    const cache = new StatementCache(db);

    expect(cache.prepare('SELECT 1')).toBe(cache.prepare('SELECT 1'));
  });

  it('drops the least recently used statement above the limit', () => {
    const cache = new StatementCache(db, 2);
    const one = cache.prepare('SELECT 1');
    const two = cache.prepare('SELECT 2');
    cache.prepare('SELECT 1');

    cache.prepare('SELECT 3');

    expect(cache.prepare('SELECT 1')).toBe(one);
    expect(cache.prepare('SELECT 2')).not.toBe(two);
  });

  it('uses an index that was created after the statement was prepared', () => {
    db.exec(`
      CREATE TABLE pages (id TEXT, clicks INTEGER);
      INSERT INTO pages VALUES ('first', 30), ('second', 10), ('third', 20);
    `);
    const cache = new StatementCache(db);
    const sql = 'SELECT id FROM pages WHERE clicks > 0';
    // Without ORDER BY, the order of the rows shows how SQLite reads them: by row, then by index.
    expect(cache.prepare(sql).pluck().all()).toEqual(['first', 'second', 'third']);

    db.exec('CREATE INDEX pages_clicks ON pages(clicks)');

    expect(cache.prepare(sql).pluck().all()).toEqual(['second', 'third', 'first']);
  });
});
