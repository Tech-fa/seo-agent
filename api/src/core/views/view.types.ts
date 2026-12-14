import type { JsonPathFilter, StoreSort } from '../store/store.types';

export const PLATFORM_VIEW_COLLECTIONS = [
  'runs',
  'changes',
  'approvals',
  'contacts',
] as const;

export const VIEW_WIDGET_TYPES = [
  'table',
  'line',
  'bar',
  'beforeAfter',
  'list',
  'markdown',
  'stat',
] as const;

export type ViewWidgetType = (typeof VIEW_WIDGET_TYPES)[number];

export const VIEW_METRIC_OPS = ['sum', 'avg', 'weightedAvg', 'count'] as const;
export type ViewMetricOp = (typeof VIEW_METRIC_OPS)[number];

export interface ViewQueryMetric {
  op: ViewMetricOp;
  field?: string;
  weightField?: string;
  as?: string;
}

export interface ViewQueryDateRange {
  field: string;
  start?: string;
  end?: string;
}

export interface ViewQuery {
  collection: string;
  filter?: JsonPathFilter[];
  groupBy?: string;
  metrics?: ViewQueryMetric[];
  dateRange?: ViewQueryDateRange;
  sort?: StoreSort[];
  limit?: number;
}

export interface ViewWidget {
  type: ViewWidgetType;
  title?: string;
  query?: ViewQuery;
  options?: Record<string, unknown>;
}

export interface ViewWriteInput {
  id?: string;
  title: string;
  description?: string;
  widgets: ViewWidget[];
}

export interface ViewRecord {
  id: string;
  kind: string;
  title: string;
  description?: string;
  instanceId?: string | null;
  workspaceId?: string | null;
  seedVersion: number;
  editedByYou: boolean;
  widgets: ViewWidget[];
}

export interface ViewValidationError {
  path: string;
  message: string;
}

export type QueryResultRow = Record<string, unknown>;