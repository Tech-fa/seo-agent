import { Injectable, OnModuleInit } from '@nestjs/common';
import { loadAgentPacksFromDisk } from '../../load-agent-packs';
import { StoreService } from '../store/store.service';
import type { StoreWriteInput } from '../store/store.types';
import type { AgentKindListItem, IAgentsService } from './agents.service.interface';
import {
  DataDefinedDomainError,
  DataDefinedErrorCode,
} from './data-defined.errors';
import type {
  DataDefinedExportBundle,
  DataDefinedKindRecord,
  DataDefinedKindWriteInput,
} from './data-defined.types';
import { validateDataDefinedWrite } from './data-defined.validator';
import {
  exportBundleToWriteInput,
  loadTasksForKind,
  readDataDefinedRecord,
  recordToExportBundle,
  upsertDataDefinedTasks,
} from './export-import';
import { PackRegistry } from './pack-registry';
import type { RegisteredAgentPack, RegisteredPackState } from './registered-pack';
import {
  AGENT_KINDS_COLLECTION,
  persistPackState,
  upsertSeedTasks,
  upsertSeedViews,
} from './seed-sync';
import { listAllShareableTools } from './shareable-tools';

@Injectable()
export class AgentsService implements IAgentsService, OnModuleInit {
  readonly moduleId = 'agents' as const;

  private readonly registry = new PackRegistry();

  constructor(private readonly store: StoreService) {}

  async onModuleInit(): Promise<void> {
    const packs = await loadAgentPacksFromDisk();
    this.registry.registerAll(packs);
    this.syncAll();
    this.loadDataDefinedFromStore();
  }

  private loadDataDefinedFromStore(): void {
    const docs = this.store.find(AGENT_KINDS_COLLECTION, {
      filters: [{ path: 'source', op: 'eq', value: 'data' }],
    });
    for (const doc of docs) {
      this.registry.registerDataDefined(doc as unknown as DataDefinedKindRecord);
    }
  }

  private syncAll(): void {
    for (const pack of this.registry.listEnabled()) {
      if (pack.state.source === 'code') {
        this.syncPack(pack);
      }
    }
    for (const state of this.registry.listStates()) {
      if (!state.enabled && state.source === 'code') {
        persistPackState(this.store, {
          kindId: state.kindId,
          enabled: false,
          version: state.version,
          problems: state.problems,
          manifest: { id: state.kindId },
        });
      }
    }
  }

  private syncPack(pack: RegisteredAgentPack): void {
    const { kindId } = pack.state;
    upsertSeedTasks(this.store, kindId, pack.contributions.seedTasks);
    upsertSeedViews(this.store, kindId, pack.contributions.seedViews);
    persistPackState(this.store, {
      kindId,
      enabled: true,
      version: pack.manifest.version,
      problems: [],
      manifest: pack.manifest as unknown as Record<string, unknown>,
    });
  }

  registerPackForTests(raw: unknown): void {
    const state = this.registry.register(raw);
    const pack = this.registry.getRegistered(state.kindId);
    if (pack) {
      this.syncPack(pack);
      return;
    }

    const manifest =
      (raw as { manifest?: Record<string, unknown> }).manifest ?? {
        id: state.kindId,
      };
    persistPackState(this.store, {
      kindId: state.kindId,
      enabled: false,
      version: state.version,
      problems: state.problems,
      manifest,
    });
  }

  listKinds(): AgentKindListItem[] {
    return this.registry.listStates().map((state) => {
      const pack = this.registry.getRegistered(state.kindId);
      const manifest = pack?.manifest;
      return {
        id: state.kindId,
        name: manifest?.name ?? state.kindId,
        description: manifest?.description ?? '',
        version: state.version,
        enabled: state.enabled,
        problems: state.problems,
        requires: manifest?.requires ?? {},
        source: state.source,
      };
    });
  }

  listShareableTools() {
    return listAllShareableTools(this.registry);
  }

  getRegistered(kindId: string): RegisteredAgentPack | null {
    return this.registry.getRegistered(kindId);
  }

  listEnabledPacks(): RegisteredAgentPack[] {
    return this.registry.listEnabled();
  }

  getPackState(kindId: string): RegisteredPackState | null {
    return this.registry.getState(kindId);
  }

  setKindEnabled(kindId: string, enabled: boolean): AgentKindListItem {
    const state = this.registry.getState(kindId);
    if (!state) {
      throw new DataDefinedDomainError(
        DataDefinedErrorCode.KIND_NOT_FOUND,
        `Agent kind not found: ${kindId}`,
      );
    }
    this.registry.setEnabled(kindId, enabled);
    if (state.source === 'code') {
      const pack = this.registry.getRegistered(kindId);
      persistPackState(this.store, {
        kindId,
        enabled,
        version: state.version,
        problems: state.problems,
        manifest:
          (pack?.manifest as unknown as Record<string, unknown>) ?? {
            id: kindId,
          },
      });
    } else {
      this.store.patch(AGENT_KINDS_COLLECTION, kindId, { enabled });
    }
    return this.listKinds().find((k) => k.id === kindId)!;
  }

  createDataDefined(input: DataDefinedKindWriteInput): AgentKindListItem {
    validateDataDefinedWrite(input, this.registry);
    const record: DataDefinedKindRecord = {
      id: input.id,
      kindId: input.id,
      source: 'data',
      enabled: input.enabled ?? true,
      version: '1.0.0',
      problems: [],
      name: input.name.trim(),
      description: input.description?.trim() ?? '',
      rolePrompt: input.rolePrompt.trim(),
      requires: input.requires ?? {},
      budgets: input.budgets ?? [],
      actionTypes: input.actionTypes ?? [],
      settingsSchema: input.settingsSchema,
    };
    this.store.put(AGENT_KINDS_COLLECTION, record as unknown as StoreWriteInput);
    upsertDataDefinedTasks(this.store, input.id, input.tasks);
    this.registry.registerDataDefined(record);
    return this.listKinds().find((k) => k.id === input.id)!;
  }

  updateDataDefined(
    kindId: string,
    input: DataDefinedKindWriteInput,
  ): AgentKindListItem {
    const existing = readDataDefinedRecord(this.store, kindId);
    if (!existing) {
      throw new DataDefinedDomainError(
        DataDefinedErrorCode.NOT_DATA_DEFINED,
        `Not a data-defined agent: ${kindId}`,
      );
    }
    validateDataDefinedWrite({ ...input, id: kindId }, this.registry, {
      allowExistingId: kindId,
    });
    const record: DataDefinedKindRecord = {
      ...existing,
      name: input.name.trim(),
      description: input.description?.trim() ?? '',
      rolePrompt: input.rolePrompt.trim(),
      requires: input.requires ?? {},
      budgets: input.budgets ?? [],
      actionTypes: input.actionTypes ?? [],
      settingsSchema: input.settingsSchema,
    };
    this.store.patch(
      AGENT_KINDS_COLLECTION,
      kindId,
      record as unknown as Record<string, unknown>,
    );
    upsertDataDefinedTasks(this.store, kindId, input.tasks);
    this.registry.registerDataDefined(record);
    return this.listKinds().find((k) => k.id === kindId)!;
  }

  exportDataDefined(kindId: string): DataDefinedExportBundle {
    const record = readDataDefinedRecord(this.store, kindId);
    if (!record) {
      throw new DataDefinedDomainError(
        DataDefinedErrorCode.NOT_DATA_DEFINED,
        `Not a data-defined agent: ${kindId}`,
      );
    }
    const tasks = loadTasksForKind(this.store, kindId);
    return recordToExportBundle(record, tasks);
  }

  importDataDefined(
    bundle: DataDefinedExportBundle,
    newId?: string,
  ): AgentKindListItem {
    const kindId = newId ?? bundle.id;
    const writeInput = exportBundleToWriteInput(bundle, kindId);
    return this.createDataDefined(writeInput);
  }

  /** @internal */
  getRegistryForTests(): PackRegistry {
    return this.registry;
  }

  getTools(kindId: string) {
    return this.registry.getTools(kindId);
  }

  getSeedTasks(kindId: string) {
    return this.registry.getSeedTasks(kindId);
  }

  getSummaryProviders(kindId: string) {
    return this.registry.getSummaryProviders(kindId);
  }

  getGuardRules(kindId: string) {
    return this.registry.getGuardRules(kindId);
  }

  getActionTypes(kindId: string) {
    return this.registry.getActionTypes(kindId);
  }

  getBudgets(kindId: string) {
    return this.registry.getBudgets(kindId);
  }

  getEvaluators(kindId: string) {
    return this.registry.getEvaluators(kindId);
  }

  getSeedViews(kindId: string) {
    return this.registry.getSeedViews(kindId);
  }

  getViewableCollections(kindId: string) {
    return this.registry.getViewableCollections(kindId);
  }

  getJobs(kindId: string) {
    return this.registry.getJobs(kindId);
  }

  getEligibilityRules(kindId: string) {
    return this.registry.getEligibilityRules(kindId);
  }

  getSettingsSchema(kindId: string) {
    return this.registry.getSettingsSchema(kindId);
  }

  getProfileSchema(kindId: string) {
    return this.registry.getProfileSchema(kindId);
  }

  getDiscoveryTaskSlug(kindId: string) {
    return this.registry.getDiscoveryTaskSlug(kindId);
  }
}