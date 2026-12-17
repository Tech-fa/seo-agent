import type { IBrowserService } from '../browser/browser.service.interface';
import type { IConnectionsService } from '../connections/connections.service.interface';
import type { IEventsService } from '../store/events.service.interface';
import type { IInstancesService } from '../instances/instances.service.interface';
import type { IStoreService } from '../store/store.service.interface';
import type { InstanceRecord } from '../instances/instance.types';
import type { PackToolContext } from '../sdk/pack-types';
import { createScopedStore } from './scoped-store';
import type { RunRecord, ToolContext } from './tool.types';

export function buildToolContext(params: {
  instance: InstanceRecord;
  store: IStoreService;
  events: IEventsService;
  run: RunRecord | null;
  workspaceWideReadOnly?: boolean;
  browser?: IBrowserService;
  connections?: IConnectionsService;
  instances?: IInstancesService;
}): ToolContext {
  const scoped = createScopedStore(params.store, {
    workspaceId: params.instance.workspaceId,
    instanceId: params.instance.id,
    kindId: params.instance.kindId,
    workspaceWideReadOnly: params.workspaceWideReadOnly,
  });

  const packTool: PackToolContext = {
    store: scoped,
    events: params.events,
    workspaceId: params.instance.workspaceId,
    instanceId: params.instance.id,
    profile: params.instance.profile,
    services: params.browser ? { browser: params.browser } : undefined,
    connections: params.connections,
    instances: params.instances,
  };

  return {
    instance: params.instance,
    workspaceId: params.instance.workspaceId,
    run: params.run,
    store: scoped,
    events: params.events,
    packTool,
  };
}