import type { IAgentsService } from '../agents/agents.service.interface';
import type { IStoreService } from '../store/store.service.interface';
import type { JsonPathFilter, StoreDocument } from '../store/store.types';
import {
  isViewCollectionAllowed,
  showUnmeasured,
  unmeasuredFields,
} from './view.collections';
import type { QueryResultRow, ViewQuery } from './view.types';

export const MAX_QUERY_ROWS = 5000;

function readPath(doc: StoreDocument, path: string): unknown {
  if (path === 'id') {
    return doc.id;
  }
  if (path === 'workspaceId') {
    return doc.workspaceId;
  }
  if (path === 'instanceId') {
    return doc.instanceId;
  }
  if (path === 'createdAt') {
    return doc.createdAt;
  }
  if (path === 'updatedAt') {
    return doc.updatedAt;
  }
  let current: unknown = doc;
  for (const segment of path.split('.')) {
    if (current === null || current === undefined) {
      return undefined;
    }
    if (typeof current !== 'object') {
      return undefined;
    }
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function toNumber(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function compareValues(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') {
    return a - b;
  }
  return String(a ?? '').localeCompare(String(b ?? ''));
}

export function executeViewQuery(
  store: IStoreService,
  params: {
    workspaceId: string;
    instanceId: string;
    kindId: string;
    query: ViewQuery;
    agents: IAgentsService;
  },
): QueryResultRow[] {
  const { query, workspaceId, instanceId, kindId, agents } = params;
  if (!isViewCollectionAllowed(query.collection, kindId, agents)) {
    throw new Error(`Collection is not readable by views: ${query.collection}`);
  }

  const filters: JsonPathFilter[] = [...(query.filter ?? [])];
  if (query.dateRange) {
    const { field, start, end } = query.dateRange;
    if (start) {
      filters.push({ path: field, op: 'gte', value: start });
    }
    if (end) {
      filters.push({ path: field, op: 'lte', value: end });
    }
  }

  // Applied last, so that rows are sorted and cut by their real figures.
  const unmeasured = unmeasuredFields(query.collection, kindId, agents, {
    store,
    workspaceId,
    instanceId,
  });

  const fetchLimit = Math.min(query.limit ?? MAX_QUERY_ROWS, MAX_QUERY_ROWS);
  const documents = store.find(query.collection, {
    workspaceId,
    instanceId,
    filters,
    // A sum over a part of the rows would be wrong without anyone noticing.
    limit: query.groupBy ? undefined : fetchLimit,
  });

  if (!query.groupBy) {
    const rows = documents.map((doc) => ({ ...doc })) as QueryResultRow[];
    if (query.sort?.length) {
      rows.sort((left, right) => {
        for (const sort of query.sort ?? []) {
          const cmp = compareValues(
            readPath(left as StoreDocument, sort.path),
            readPath(right as StoreDocument, sort.path),
          );
          if (cmp !== 0) {
            return sort.direction === 'desc' ? -cmp : cmp;
          }
        }
        return 0;
      });
    }
    return showUnmeasured(rows.slice(0, fetchLimit), unmeasured);
  }

  const groups = new Map<string, StoreDocument[]>();
  for (const doc of documents) {
    const key = String(readPath(doc, query.groupBy) ?? '');
    const bucket = groups.get(key) ?? [];
    bucket.push(doc);
    groups.set(key, bucket);
  }

  const metrics = query.metrics ?? [{ op: 'count' as const, as: 'count' }];
  const rows: QueryResultRow[] = [];

  for (const [groupKey, docs] of groups) {
    const row: QueryResultRow = { [query.groupBy]: groupKey };
    for (const metric of metrics) {
      const name = metric.as ?? metric.op;
      if (metric.op === 'count') {
        row[name] = docs.length;
        continue;
      }
      if (metric.op === 'sum' && metric.field) {
        row[name] = docs.reduce(
          (sum, doc) => sum + toNumber(readPath(doc, metric.field!)),
          0,
        );
        continue;
      }
      if (metric.op === 'avg' && metric.field) {
        const total = docs.reduce(
          (sum, doc) => sum + toNumber(readPath(doc, metric.field!)),
          0,
        );
        row[name] = docs.length ? total / docs.length : 0;
        continue;
      }
      if (
        metric.op === 'weightedAvg' &&
        metric.field &&
        metric.weightField
      ) {
        let weightSum = 0;
        let weighted = 0;
        for (const doc of docs) {
          const weight = toNumber(readPath(doc, metric.weightField));
          weighted += toNumber(readPath(doc, metric.field)) * weight;
          weightSum += weight;
        }
        row[name] = weightSum ? weighted / weightSum : 0;
        continue;
      }
      row[name] = null;
    }
    rows.push(row);
  }

  if (query.sort?.length) {
    rows.sort((left, right) => {
      for (const sort of query.sort ?? []) {
        const cmp = compareValues(left[sort.path], right[sort.path]);
        if (cmp !== 0) {
          return sort.direction === 'desc' ? -cmp : cmp;
        }
      }
      return 0;
    });
  }

  const unmeasuredMetrics = metrics
    .filter((metric) => unmeasured.includes(metric.field ?? ''))
    .map((metric) => metric.as ?? metric.op);
  return showUnmeasured(rows.slice(0, fetchLimit), unmeasuredMetrics);
}
