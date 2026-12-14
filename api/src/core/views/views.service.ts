import { Inject, Injectable, forwardRef } from '@nestjs/common';
import { ulid } from 'ulid';
import { InstanceStreamService } from '../agent-session/instance-stream.service';
import { AgentsService } from '../agents/agents.service';
import { VIEWS_COLLECTION } from '../agents/seed-sync';
import { namespaceViewId } from '../agents/namespacing';
import type { InstanceRecord } from '../instances/instance.types';
import { StoreService } from '../store/store.service';
import type { StoreDocument } from '../store/store.types';
import { executeViewQuery } from './query-executor';
import {
  validateViewCollections,
  validateViewStructure,
} from './view.schema';
import type {
  QueryResultRow,
  ViewQuery,
  ViewRecord,
  ViewValidationError,
  ViewWriteInput,
} from './view.types';
import type { IViewsService } from './views.service.interface';

function toViewRecord(doc: StoreDocument): ViewRecord {
  const body =
    (doc.body as { description?: string; widgets?: ViewRecord['widgets'] }) ??
    {};
  const widgets =
    body.widgets ??
    (doc.widgets as ViewRecord['widgets'] | undefined) ??
    [];
  return {
    id: doc.id,
    kind: String(doc.kind ?? ''),
    title: String(doc.title ?? ''),
    description:
      (doc.description as string | undefined) ?? body.description ?? undefined,
    instanceId: doc.instanceId,
    workspaceId: doc.workspaceId,
    seedVersion: Number(doc.seedVersion ?? 0),
    editedByYou: Boolean(doc.editedByYou),
    widgets,
  };
}

@Injectable()
export class ViewsService implements IViewsService {
  readonly moduleId = 'views' as const;

  constructor(
    private readonly store: StoreService,
    private readonly agents: AgentsService,
    @Inject(forwardRef(() => InstanceStreamService))
    private readonly stream: InstanceStreamService,
  ) {}

  listForInstance(instance: InstanceRecord): ViewRecord[] {
    const docs = this.store.find(VIEWS_COLLECTION, {
      filters: [{ path: 'kind', op: 'eq', value: instance.kindId }],
    });
    return docs
      .filter(
        (doc) =>
          doc.instanceId == null ||
          doc.instanceId === '' ||
          doc.instanceId === instance.id,
      )
      .map(toViewRecord);
  }

  get(viewId: string): ViewRecord | null {
    const doc = this.store.get(VIEWS_COLLECTION, viewId);
    return doc ? toViewRecord(doc) : null;
  }

  validateWrite(
    input: unknown,
    kindId: string,
  ):
    | { ok: true; value: ViewWriteInput }
    | { ok: false; errors: ViewValidationError[] } {
    const structured = validateViewStructure(input);
    if (!structured.ok) {
      return structured;
    }
    const collectionErrors = validateViewCollections(
      structured.value,
      kindId,
      this.agents,
    );
    if (collectionErrors.length > 0) {
      return { ok: false, errors: collectionErrors };
    }
    return structured;
  }

  writeForInstance(
    instance: InstanceRecord,
    input: ViewWriteInput,
  ): ViewRecord {
    const id =
      input.id ??
      namespaceViewId(instance.kindId, `agent-${ulid().toLowerCase()}`);
    const body = {
      description: input.description,
      widgets: input.widgets,
    };
    const existing = this.store.get(VIEWS_COLLECTION, id);
    if (existing) {
      this.store.patch(VIEWS_COLLECTION, id, {
        title: input.title,
        description: input.description,
        body,
        editedByYou: true,
        instanceId: instance.id,
        workspaceId: instance.workspaceId,
      });
    } else {
      this.store.put(VIEWS_COLLECTION, {
        id,
        kind: instance.kindId,
        title: input.title,
        description: input.description,
        instanceId: instance.id,
        workspaceId: instance.workspaceId,
        seedVersion: 0,
        editedByYou: true,
        body,
      });
    }
    const view = this.get(id)!;
    this.stream.publishViewUpdated(instance.id, view);
    return view;
  }

  runQuery(
    instance: InstanceRecord,
    query: ViewQuery,
  ): QueryResultRow[] {
    return executeViewQuery(this.store, {
      workspaceId: instance.workspaceId,
      instanceId: instance.id,
      kindId: instance.kindId,
      query,
      agents: this.agents,
    });
  }
}