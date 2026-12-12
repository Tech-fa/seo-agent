import { SqliteStore } from './sqlite-store';

export function createSqliteStore(databasePath: string): SqliteStore {
  return new SqliteStore(databasePath);
}