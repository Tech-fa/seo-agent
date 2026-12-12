import type {
  CountQuery,
  FindQuery,
  StoreDocument,
  StoreWriteInput,
} from './store.types';

/** Public contract for the `store` core module. */
export interface IStoreService {
  readonly moduleId: 'store';

  get(collection: string, id: string): StoreDocument | null;
  put(collection: string, document: StoreWriteInput): StoreDocument;
  patch(
    collection: string,
    id: string,
    patch: Record<string, unknown>,
  ): StoreDocument;
  find(collection: string, query?: FindQuery): StoreDocument[];
  delete(collection: string, id: string): boolean;
  count(collection: string, query?: CountQuery): number;
  transaction<T>(fn: (store: IStoreService) => T): T;
  ensureIndex(collection: string, jsonPath: string): void;
}

export type {
  CountQuery,
  FindQuery,
  JsonPathFilter,
  JsonPathFilterOp,
  StoreDocument,
  StoreSort,
  StoreWriteInput,
} from './store.types';