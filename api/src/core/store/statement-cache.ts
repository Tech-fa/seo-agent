import type Database from 'better-sqlite3';

/** Above the number of different statements the app uses in normal work; a filter with a list makes one per list length. */
export const MAX_CACHED_STATEMENTS = 200;

/**
 * Reuses prepared statements by their SQL and drops the least recently used one above the limit.
 *
 * The memory of a dropped statement is only freed when the event loop runs, so a long loop must not
 * prepare one for each row. A schema change needs no clearing: SQLite compiles a statement again
 * when the schema is not the one it was prepared for.
 */
export class StatementCache {
  private readonly statements = new Map<string, Database.Statement>();

  constructor(
    private readonly db: Database.Database,
    private readonly limit = MAX_CACHED_STATEMENTS,
  ) {}

  prepare(sql: string): Database.Statement {
    const cached = this.statements.get(sql);
    const statement = cached ?? this.db.prepare(sql);
    // A Map keeps insertion order: the first key is the least recently used one.
    this.statements.delete(sql);
    this.statements.set(sql, statement);
    if (this.statements.size > this.limit) {
      const [oldest] = this.statements.keys();
      this.statements.delete(oldest);
    }
    return statement;
  }
}
