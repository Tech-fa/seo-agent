/** Public contract for recording and querying platform events (NFR-OBS-01). */
export interface EventScope {
  workspaceId?: string | null;
  instanceId?: string | null;
}

export interface EventRecord {
  id: string;
  workspaceId?: string | null;
  instanceId?: string | null;
  type: string;
  recordedAt: string;
  data: Record<string, unknown>;
}

export interface EventListFilters {
  workspaceId?: string;
  instanceId?: string;
  type?: string;
  since?: string;
  until?: string;
  limit?: number;
}

export interface IEventsService {
  readonly moduleId: 'store';
  record(
    scope: EventScope,
    type: string,
    data: Record<string, unknown>,
  ): EventRecord;
  list(filters?: EventListFilters): EventRecord[];
}