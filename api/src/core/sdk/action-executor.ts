import type { IBrowserService } from '../browser/browser.service.interface';
import type { IInstancesService } from '../instances/instances.service.interface';
import type { IStoreService } from '../store/store.service.interface';
import type { IMailService } from '../mail/mail.service.interface';

export interface PackActionExecutorServices {
  mail?: IMailService;
  browser?: IBrowserService;
  instances?: IInstancesService;
}

export interface PackActionExecutorContext {
  store: IStoreService;
  workspaceId: string;
  instanceId: string;
  kindId: string;
  draft: Record<string, unknown>;
  services?: PackActionExecutorServices;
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