import type { PackManifest } from '../sdk/pack-types';
import type { RegisteredAgentPack, RegisteredPackState } from './registered-pack';

export interface AgentKindListItem {
  id: string;
  name: string;
  description: string;
  version: string;
  enabled: boolean;
  problems: string[];
  requires: PackManifest['requires'];
  settingsSchema?: Record<string, unknown>;
  source: 'code' | 'data';
}

/** Public contract for the `agents` core module. */
export interface IAgentsService {
  readonly moduleId: 'agents';

  listKinds(): AgentKindListItem[];

  listShareableTools(): {
    name: string;
    description: string;
    readOnly: boolean;
    ownerKindId?: string;
  }[];

  createDataDefined(
    input: import('./data-defined.types').DataDefinedKindWriteInput,
  ): AgentKindListItem;

  updateDataDefined(
    kindId: string,
    input: import('./data-defined.types').DataDefinedKindWriteInput,
  ): AgentKindListItem;

  exportDataDefined(
    kindId: string,
  ): import('./data-defined.types').DataDefinedExportBundle;

  importDataDefined(
    bundle: import('./data-defined.types').DataDefinedExportBundle,
    newId?: string,
  ): AgentKindListItem;

  patchKindEnabled(kindId: string, enabled: boolean): AgentKindListItem;

  getRegistered(kindId: string): RegisteredAgentPack | null;

  getTools(kindId: string): RegisteredAgentPack['contributions']['tools'];

  getSeedTasks(kindId: string): RegisteredAgentPack['contributions']['seedTasks'];

  getSummaryProviders(
    kindId: string,
  ): RegisteredAgentPack['contributions']['summaryProviders'];

  getHeadlineProvider(
    kindId: string,
  ): RegisteredAgentPack['contributions']['headlineProvider'];

  getWeeklySummaryProvider(
    kindId: string,
  ): RegisteredAgentPack['contributions']['weeklySummaryProvider'];

  getGuardRules(kindId: string): RegisteredAgentPack['contributions']['guardRules'];

  getActionTypes(kindId: string): RegisteredAgentPack['contributions']['actionTypes'];

  getClaimReviewer(
    kindId: string,
  ): RegisteredAgentPack['contributions']['claimReviewer'];

  getActionExecutors(
    kindId: string,
  ): RegisteredAgentPack['contributions']['actionExecutors'];

  getBudgets(kindId: string): RegisteredAgentPack['contributions']['budgets'];

  getEvaluators(kindId: string): RegisteredAgentPack['contributions']['evaluators'];

  getSeedViews(kindId: string): RegisteredAgentPack['contributions']['seedViews'];

  getViewableCollections(
    kindId: string,
  ): RegisteredAgentPack['contributions']['viewableCollections'];

  getJobs(kindId: string): RegisteredAgentPack['contributions']['jobs'];

  getEligibilityRules(
    kindId: string,
  ): RegisteredAgentPack['contributions']['eligibilityRules'];

  getSettingsSchema(kindId: string): Record<string, unknown> | undefined;

  getProfileSchema(kindId: string): Record<string, unknown> | undefined;

  getDiscoveryTaskSlug(kindId: string): string | undefined;

  getPackState(kindId: string): RegisteredPackState | null;

  /** @internal Unit tests register packs without touching disk. */
  registerPackForTests(raw: unknown): void;
}