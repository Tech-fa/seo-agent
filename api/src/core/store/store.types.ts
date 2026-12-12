export const RESERVED_DOCUMENT_KEYS = new Set([
  'id',
  'workspaceId',
  'instanceId',
  'createdAt',
  'updatedAt',
]);

export type JsonPathFilterOp =
  | 'eq'
  | 'neq'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'exists'
  | 'in';

export interface JsonPathFilter {
  path: string;
  op: JsonPathFilterOp;
  value?: unknown;
}

export interface StoreSort {
  path: string;
  direction?: 'asc' | 'desc';
}

export interface FindQuery {
  workspaceId?: string;
  instanceId?: string;
  filters?: JsonPathFilter[];
  sort?: StoreSort[];
  limit?: number;
}

export type StoreWriteInput = {
  id?: string;
  workspaceId?: string | null;
  instanceId?: string | null;
} & Record<string, unknown>;

export type StoreDocument = {
  id: string;
  workspaceId?: string | null;
  instanceId?: string | null;
  createdAt: string;
  updatedAt: string;
} & Record<string, unknown>;

export interface CountQuery {
  workspaceId?: string;
  instanceId?: string;
  filters?: JsonPathFilter[];
}