import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { storeDatabasePath } from '../../config/app.config';
import { createSqliteStore } from './store-connection';
import type { IStoreService } from './store.service.interface';
import type {
  CountQuery,
  FindQuery,
  StoreDocument,
  StoreWriteInput,
} from './store.types';
import type { SqliteStore } from './sqlite-store';

@Injectable()
export class StoreService implements IStoreService, OnModuleInit, OnModuleDestroy {
  readonly moduleId = 'store' as const;
  private backend!: SqliteStore;

  onModuleInit(): void {
    this.backend = createSqliteStore(storeDatabasePath());
  }

  onModuleDestroy(): void {
    this.backend?.close();
  }

  get(collection: string, id: string): StoreDocument | null {
    return this.backend.get(collection, id);
  }

  put(collection: string, document: StoreWriteInput): StoreDocument {
    return this.backend.put(collection, document);
  }

  patch(
    collection: string,
    id: string,
    patch: Record<string, unknown>,
  ): StoreDocument {
    return this.backend.patch(collection, id, patch);
  }

  find(collection: string, query?: FindQuery): StoreDocument[] {
    return this.backend.find(collection, query);
  }

  delete(collection: string, id: string): boolean {
    return this.backend.delete(collection, id);
  }

  count(collection: string, query?: CountQuery): number {
    return this.backend.count(collection, query);
  }

  transaction<T>(fn: (store: IStoreService) => T): T {
    return this.backend.transaction(() => fn(this));
  }

  ensureIndex(collection: string, jsonPath: string): void {
    this.backend.ensureIndex(collection, jsonPath);
  }

  /** @internal Tests and crash harness use a dedicated database file. */
  attachForTests(backend: SqliteStore): void {
    this.backend = backend;
  }

  /** @internal Integration tests inspect the raw database. */
  getBackendForTests(): SqliteStore {
    return this.backend;
  }
}