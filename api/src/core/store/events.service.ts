import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ulid } from 'ulid';
import { storeDatabasePath } from '../../config/app.config';
import type { SqliteStore } from './sqlite-store';
import { createSqliteStore } from './store-connection';
import type {
  EventListFilters,
  EventRecord,
  EventScope,
  IEventsService,
} from './events.service.interface';

const EVENTS_TABLE = 'platform_events';

type EventRow = {
  id: string;
  workspace_id: string | null;
  instance_id: string | null;
  type: string;
  recorded_at: string;
  data: string;
};

function rowToEvent(row: EventRow): EventRecord {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    instanceId: row.instance_id,
    type: row.type,
    recordedAt: row.recorded_at,
    data: JSON.parse(row.data) as Record<string, unknown>,
  };
}

export class SqliteEvents {
  constructor(private readonly store: SqliteStore) {}

  ensureSchema(): void {
    const db = this.store.getDatabase();
    db.exec(`
      CREATE TABLE IF NOT EXISTS ${EVENTS_TABLE} (
        id TEXT PRIMARY KEY NOT NULL,
        workspace_id TEXT,
        instance_id TEXT,
        type TEXT NOT NULL,
        recorded_at TEXT NOT NULL,
        data JSON NOT NULL
      );
      CREATE INDEX IF NOT EXISTS platform_events_instance_type_time
        ON ${EVENTS_TABLE}(instance_id, type, recorded_at);
      CREATE INDEX IF NOT EXISTS platform_events_workspace_time
        ON ${EVENTS_TABLE}(workspace_id, recorded_at);
    `);
  }

  record(
    scope: EventScope,
    type: string,
    data: Record<string, unknown>,
  ): EventRecord {
    return this.store.transaction(() => {
      this.ensureSchema();
      const db = this.store.getDatabase();
      const id = ulid();
      const recordedAt = new Date().toISOString();
      const workspaceId = scope.workspaceId ?? null;
      const instanceId = scope.instanceId ?? null;
      db.prepare(
        `INSERT INTO ${EVENTS_TABLE}
         (id, workspace_id, instance_id, type, recorded_at, data)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        workspaceId,
        instanceId,
        type,
        recordedAt,
        JSON.stringify(data),
      );
      return {
        id,
        workspaceId,
        instanceId,
        type,
        recordedAt,
        data,
      };
    });
  }

  list(filters: EventListFilters = {}): EventRecord[] {
    this.ensureSchema();
    const db = this.store.getDatabase();
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (filters.workspaceId !== undefined) {
      clauses.push('workspace_id = ?');
      params.push(filters.workspaceId);
    }
    if (filters.instanceId !== undefined) {
      clauses.push('instance_id = ?');
      params.push(filters.instanceId);
    }
    if (filters.type !== undefined) {
      clauses.push('type = ?');
      params.push(filters.type);
    }
    if (filters.since !== undefined) {
      clauses.push('recorded_at >= ?');
      params.push(filters.since);
    }
    if (filters.until !== undefined) {
      clauses.push('recorded_at <= ?');
      params.push(filters.until);
    }

    const where =
      clauses.length > 0 ? ` WHERE ${clauses.join(' AND ')}` : '';
    let sql = `SELECT * FROM ${EVENTS_TABLE}${where} ORDER BY recorded_at ASC`;
    if (filters.limit !== undefined) {
      sql += ' LIMIT ?';
      params.push(filters.limit);
    }

    const rows = db.prepare(sql).all(...params) as EventRow[];
    return rows.map(rowToEvent);
  }
}

@Injectable()
export class EventsService implements IEventsService, OnModuleInit, OnModuleDestroy {
  readonly moduleId = 'store' as const;
  private store!: SqliteStore;
  private events!: SqliteEvents;

  onModuleInit(): void {
    this.store = createSqliteStore(storeDatabasePath());
    this.events = new SqliteEvents(this.store);
    this.events.ensureSchema();
  }

  onModuleDestroy(): void {
    this.store?.close();
  }

  record(
    scope: EventScope,
    type: string,
    data: Record<string, unknown>,
  ): EventRecord {
    return this.events.record(scope, type, data);
  }

  list(filters?: EventListFilters): EventRecord[] {
    return this.events.list(filters);
  }

  /** @internal Tests attach a store at a custom path. */
  attachForTests(store: SqliteStore): void {
    this.store = store;
    this.events = new SqliteEvents(store);
    this.events.ensureSchema();
  }
}