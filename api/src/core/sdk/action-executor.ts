import type { IStoreService } from '../store/store.service.interface';

export interface PackActionExecutorContext {
  store: IStoreService;
  workspaceId: string;
  instanceId: string;
  kindId: string;
  draft: Record<string, unknown>;
}

export interface PackActionExecutorResult {
  ok: boolean;
  detail?: string;
  guardRuleId?: string;
}

export interface PackActionExecutor {
  /** Local action type id (namespaced at registry). */
  actionTypeId: string;
  execute: (
    ctx: PackActionExecutorContext,
  ) => Promise<PackActionExecutorResult>;
}