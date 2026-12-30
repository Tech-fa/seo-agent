export type ViewWidgetType =
  | 'table'
  | 'line'
  | 'bar'
  | 'beforeAfter'
  | 'list'
  | 'markdown'
  | 'stat';

export interface ViewQuery {
  collection: string;
  groupBy?: string;
  metrics?: Array<{
    op: 'sum' | 'avg' | 'weightedAvg' | 'count';
    field?: string;
    weightField?: string;
    as?: string;
  }>;
  sort?: Array<{ path: string; direction?: 'asc' | 'desc' }>;
  limit?: number;
}

export interface ViewWidget {
  type: ViewWidgetType;
  title?: string;
  query?: ViewQuery;
  /** Table columns, in order. All fields when left out. */
  columns?: string[];
  options?: Record<string, unknown>;
}

export interface ViewDocument {
  id: string;
  title: string;
  description?: string;
  widgets: ViewWidget[];
}