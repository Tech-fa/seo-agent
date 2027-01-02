import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { ulid } from 'ulid';
import { assertValidCollectionName, quoteIdentifier } from './collection-name';
import { deepMerge } from './deep-merge';
import { sqliteJsonExtract } from './json-path';
import { StatementCache } from './statement-cache';
import type {
  CountQuery,
  FindQuery,
  StoreDocument,
  StoreWriteInput,
} from './store.types';
import { RESERVED_DOCUMENT_KEYS } from './store.types';

export class DocumentNotFoundError extends Error {
  constructor(collection: string, id: string) {
    super(`Document not found: ${collection}/${id}`);
    this.name = 'DocumentNotFoundError';
  }
}

type Row = {
  id: string;
  workspace_id: string | null;
  instance_id: string | null;
  created_at: string;
  updated_at: string;
  body: string;
};

function nowIso(): string {
  return new Date().toISOString();
}

function bodyFromInput(input: StoreWriteInput): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (!RESERVED_DOCUMENT_KEYS.has(key)) {
      body[key] = value;
    }
  }
  return body;
}

function rowToDocument(row: Row): StoreDocument {
  const parsed = JSON.parse(row.body) as Record<string, unknown>;
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    instanceId: row.instance_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...parsed,
  };
}

function collectQueryParams(
  collection: string,
  query: FindQuery | CountQuery,
): { sql: string; params: unknown[] } {
  assertValidCollectionName(collection);
  const table = quoteIdentifier(collection);
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (query.workspaceId !== undefined) {
    clauses.push('workspace_id = ?');
    params.push(query.workspaceId);
  }
  if (query.instanceId !== undefined) {
    clauses.push('instance_id = ?');
    params.push(query.instanceId);
  }

  for (const filter of query.filters ?? []) {
    const expr = sqliteJsonExtract(filter.path);
    switch (filter.op) {
      case 'eq':
        clauses.push(`${expr} = ?`);
        params.push(filter.value);
        break;
      case 'neq':
        clauses.push(`${expr} != ?`);
        params.push(filter.value);
        break;
      case 'gt':
        clauses.push(`${expr} > ?`);
        params.push(filter.value);
        break;
      case 'gte':
        clauses.push(`${expr} >= ?`);
        params.push(filter.value);
        break;
      case 'lt':
        clauses.push(`${expr} < ?`);
        params.push(filter.value);
        break;
      case 'lte':
        clauses.push(`${expr} <= ?`);
        params.push(filter.value);
        break;
      case 'exists':
        clauses.push(`${expr} IS NOT NULL`);
        break;
      case 'in': {
        const values = Array.isArray(filter.value) ? filter.value : [];
        if (values.length === 0) {
          clauses.push('0');
        } else {
          clauses.push(
            `${expr} IN (${values.map(() => '?').join(', ')})`,
          );
          params.push(...values);
        }
        break;
      }
      default: {
        const _exhaustive: never = filter.op;
        throw new Error(`Unknown filter op: ${String(_exhaustive)}`);
      }
    }
  }

  const where =
    clauses.length > 0 ? ` WHERE ${clauses.join(' AND ')}` : '';
  return { sql: `SELECT * FROM ${table}${where}`, params };
}

export class SqliteStore {
  private readonly db: Database.Database;
  private readonly statements: StatementCache;
  private txDepth = 0;

  constructor(databasePath: string, options?: { open?: boolean }) {
    if (options?.open !== false) {
      mkdirSync(dirname(databasePath), { recursive: true });
    }
    this.db = new Database(databasePath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = NORMAL');
    this.db.pragma('foreign_keys = ON');
    this.statements = new StatementCache(this.db);
  }

  close(): void {
    this.db.close();
  }

  getDatabase(): Database.Database {
    return this.db;
  }

  integrityCheck(): string {
    const row = this.db.pragma('integrity_check', {
      simple: true,
    }) as string;
    return row;
  }

  ensureCollection(collection: string): void {
    assertValidCollectionName(collection);
    const table = quoteIdentifier(collection);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS ${table} (
        id TEXT PRIMARY KEY NOT NULL,
        workspace_id TEXT,
        instance_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        body JSON NOT NULL
      );
      CREATE INDEX IF NOT EXISTS ${quoteIdentifier(`${collection}_workspace_id`)} ON ${table}(workspace_id);
      CREATE INDEX IF NOT EXISTS ${quoteIdentifier(`${collection}_instance_id`)} ON ${table}(instance_id);
      CREATE INDEX IF NOT EXISTS ${quoteIdentifier(`${collection}_created_at`)} ON ${table}(created_at);
    `);
  }

  ensureIndex(collection: string, jsonPath: string): void {
    assertValidCollectionName(collection);
    this.ensureCollection(collection);
    const table = quoteIdentifier(collection);
    const expr = sqliteJsonExtract(jsonPath);
    const indexName = quoteIdentifier(
      `${collection}_idx_${jsonPath.replace(/\./g, '_')}`,
    );
    this.runWrite(() => {
      this.db.exec(
        `CREATE INDEX IF NOT EXISTS ${indexName} ON ${table}(${expr})`,
      );
    });
  }

  get(collection: string, id: string): StoreDocument | null {
    assertValidCollectionName(collection);
    this.ensureCollection(collection);
    const table = quoteIdentifier(collection);
    const row = this.statements
      .prepare(`SELECT * FROM ${table} WHERE id = ?`)
      .get(id) as Row | undefined;
    return row ? rowToDocument(row) : null;
  }

  put(collection: string, input: StoreWriteInput): StoreDocument {
    return this.runWrite(() => this.putInTransaction(collection, input));
  }

  private putInTransaction(
    collection: string,
    input: StoreWriteInput,
  ): StoreDocument {
    assertValidCollectionName(collection);
    this.ensureCollection(collection);
    const table = quoteIdentifier(collection);
    const id = input.id ?? ulid();
    const existing = this.statements
      .prepare(`SELECT * FROM ${table} WHERE id = ?`)
      .get(id) as Row | undefined;
    const timestamp = nowIso();
    const body = bodyFromInput(input);
    const workspaceId =
      input.workspaceId !== undefined
        ? input.workspaceId
        : (existing?.workspace_id ?? null);
    const instanceId =
      input.instanceId !== undefined
        ? input.instanceId
        : (existing?.instance_id ?? null);
    const createdAt = existing?.created_at ?? timestamp;
    const updatedAt = timestamp;

    this.statements
      .prepare(
        `INSERT INTO ${table} (id, workspace_id, instance_id, created_at, updated_at, body)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           workspace_id = excluded.workspace_id,
           instance_id = excluded.instance_id,
           updated_at = excluded.updated_at,
           body = excluded.body`,
      )
      .run(
        id,
        workspaceId,
        instanceId,
        createdAt,
        updatedAt,
        JSON.stringify(body),
      );

    return {
      id,
      workspaceId,
      instanceId,
      createdAt,
      updatedAt,
      ...body,
    };
  }

  patch(
    collection: string,
    id: string,
    patch: Record<string, unknown>,
  ): StoreDocument {
    return this.runWrite(() => {
      assertValidCollectionName(collection);
      this.ensureCollection(collection);
      const table = quoteIdentifier(collection);
      const row = this.statements
        .prepare(`SELECT * FROM ${table} WHERE id = ?`)
        .get(id) as Row | undefined;
      if (!row) {
        throw new DocumentNotFoundError(collection, id);
      }
      const currentBody = JSON.parse(row.body) as Record<string, unknown>;
      const patchBody = bodyFromInput(patch as StoreWriteInput);
      const merged = deepMerge(currentBody, patchBody);
      const updatedAt = nowIso();
      this.statements
        .prepare(
          `UPDATE ${table} SET updated_at = ?, body = ? WHERE id = ?`,
        )
        .run(updatedAt, JSON.stringify(merged), id);
      return rowToDocument({
        ...row,
        updated_at: updatedAt,
        body: JSON.stringify(merged),
      });
    });
  }

  find(collection: string, query: FindQuery = {}): StoreDocument[] {
    assertValidCollectionName(collection);
    this.ensureCollection(collection);
    const { sql, params } = collectQueryParams(collection, query);
    let finalSql = sql;

    if (query.sort && query.sort.length > 0) {
      const orderParts = query.sort.map((s) => {
        const expr = sqliteJsonExtract(s.path);
        const dir = s.direction === 'desc' ? 'DESC' : 'ASC';
        return `${expr} ${dir}`;
      });
      finalSql += ` ORDER BY ${orderParts.join(', ')}`;
    } else {
      finalSql += ' ORDER BY created_at ASC';
    }

    if (query.limit !== undefined) {
      finalSql += ' LIMIT ?';
      params.push(query.limit);
    }

    const rows = this.statements.prepare(finalSql).all(...params) as Row[];
    return rows.map(rowToDocument);
  }

  delete(collection: string, id: string): boolean {
    return this.runWrite(() => {
      assertValidCollectionName(collection);
      this.ensureCollection(collection);
      const table = quoteIdentifier(collection);
      const result = this.statements
        .prepare(`DELETE FROM ${table} WHERE id = ?`)
        .run(id);
      return result.changes > 0;
    });
  }

  count(collection: string, query: CountQuery = {}): number {
    assertValidCollectionName(collection);
    this.ensureCollection(collection);
    const { sql, params } = collectQueryParams(collection, query);
    const table = quoteIdentifier(collection);
    const countSql = sql.replace(`SELECT * FROM ${table}`, `SELECT COUNT(*) AS n FROM ${table}`);
    const row = this.statements.prepare(countSql).get(...params) as { n: number };
    return row.n;
  }

  transaction<T>(fn: (store: SqliteStore) => T): T {
    if (this.txDepth > 0) {
      return fn(this);
    }
    const runner = this.db.transaction(() => {
      this.txDepth += 1;
      try {
        return fn(this);
      } finally {
        this.txDepth -= 1;
      }
    });
    return runner();
  }

  private runWrite<T>(fn: () => T): T {
    if (this.txDepth > 0) {
      return fn();
    }
    return this.db.transaction(fn)();
  }
}