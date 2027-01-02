import { Injectable, OnApplicationBootstrap, OnModuleInit } from '@nestjs/common';
import { loadAgentPacksFromDisk } from '../../load-agent-packs';
import { StoreService } from '../store/store.service';
import type { StoreDocument, StoreWriteInput } from '../store/store.types';
import type { AgentKindListItem, IAgentsService } from './agents.service.interface';
import { AgentDomainError, AgentErrorCode } from './agent.errors';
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

/** Stored with problems, a kind is off because it was refused, not by the owner's choice. */
function wasRefused(stored: StoreDocument): boolean {
  return Array.isArray(stored.problems) && stored.problems.length > 0;
}

@Injectable()
export class AgentsService
  implements IAgentsService, OnModuleInit, OnApplicationBootstrap
{
  readonly moduleId = 'agents' as const;

  private readonly registry = new PackRegistry();

  constructor(private readonly store: StoreService) {}

  async onModuleInit(): Promise<void> {
    const packs = await loadAgentPacksFromDisk();
    this.registry.registerAll(packs);
  }

  onApplicationBootstrap(): void {
    this.loadDataDefinedFromStore();
    this.syncAll();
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
    this.applyStoredEnabled();
    for (const pack of this.registry.listRegistered()) {
      if (pack.state.source === 'code') {
        this.syncPack(pack);
      }
    }
    for (const state of this.registry.listStates()) {
      if (!this.registry.getRegistered(state.kindId)) {
        const stored = this.store.get(AGENT_KINDS_COLLECTION, `code:${state.kindId}`);
        if (stored && !stored.enabled) {
          // Keep why it was off: the owner may have done it before the pack was refused.
          continue;
        }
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

  private applyStoredEnabled(): void {
    const stored = this.store.find(AGENT_KINDS_COLLECTION, {});
    for (const doc of stored) {
      const kindId = String(doc.kindId ?? '');
      const enabled = Boolean(doc.enabled);
      const registered = this.registry.getRegistered(kindId);
      if (!registered || wasRefused(doc)) {
        continue;
      }
      // Earlier versions stored a `code:` document, always off, for a kind created in the app.
      if (doc.source !== registered.state.source) {
        continue;
      }
      const canEnable = registered.state.problems.length === 0;
      this.registry.setEnabled(kindId, enabled && canEnable);
    }
  }

  private syncPack(pack: RegisteredAgentPack): void {
    const { kindId, enabled } = pack.state;
    upsertSeedTasks(this.store, kindId, pack.contributions.seedTasks);
    upsertSeedViews(this.store, kindId, pack.contributions.seedViews);
    persistPackState(this.store, {
      kindId,
      enabled,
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
    return this.registry.listStates().map((state) => this.toListItem(state));
  }

  patchKindEnabled(kindId: string, enabled: boolean): AgentKindListItem {
    const state = this.registry.getState(kindId);
    if (!state) {
      throw new AgentDomainError(
        AgentErrorCode.KIND_NOT_FOUND,
        `Agent kind not found: ${kindId}`,
      );
    }
    if (enabled) {
      const pack = this.registry.getRegistered(kindId);
      if (!pack || state.problems.length > 0) {
        throw new AgentDomainError(
          AgentErrorCode.KIND_CANNOT_ENABLE,
          'Cannot enable an agent kind that failed validation',
        );
      }
    }

    const next = this.registry.setEnabled(kindId, enabled);
    if (!next) {
      throw new AgentDomainError(
        AgentErrorCode.KIND_NOT_FOUND,
        `Agent kind not found: ${kindId}`,
      );
    }

    if (state.source === 'data') {
      const record = readDataDefinedRecord(this.store, kindId);
      if (record) {
        const updated: DataDefinedKindRecord = { ...record, enabled: next.enabled };
        this.store.patch(AGENT_KINDS_COLLECTION, kindId, { enabled: next.enabled });
        this.registry.registerDataDefined(updated);
      }
    } else {
      const pack = this.registry.getRegistered(kindId);
      if (pack) {
        persistPackState(this.store, {
          kindId,
          enabled: next.enabled,
          version: pack.manifest.version,
          problems: [],
          manifest: pack.manifest as unknown as Record<string, unknown>,
        });
      } else {
        persistPackState(this.store, {
          kindId,
          enabled: false,
          version: state.version,
          problems: state.problems,
          manifest: { id: kindId },
        });
      }
    }

    return this.toListItem(this.registry.getState(kindId)!);
  }

  private toListItem(state: RegisteredPackState): AgentKindListItem {
    const pack = this.registry.getRegistered(state.kindId);
    const manifest = pack?.manifest;
    const record =
      state.source === 'data'
        ? readDataDefinedRecord(this.store, state.kindId)
        : null;
    return {
      id: state.kindId,
      name: record?.name ?? manifest?.name ?? state.kindId,
      description: record?.description ?? manifest?.description ?? '',
      version: state.version,
      enabled: state.enabled,
      problems: state.problems,
      requires: record?.requires ?? manifest?.requires ?? {},
      settingsSchema: pack
        ? this.registry.getSettingsSchema(state.kindId)
        : record?.settingsSchema,
      source: state.source,
    };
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
    return this.toListItem(this.registry.getState(input.id)!);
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
    return this.toListItem(this.registry.getState(kindId)!);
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

  getHeadlineProvider(kindId: string) {
    return this.registry.getHeadlineProvider(kindId);
  }

  getWeeklySummaryProvider(kindId: string) {
    return this.registry.getWeeklySummaryProvider(kindId);
  }

  getGuardRules(kindId: string) {
    return this.registry.getGuardRules(kindId);
  }

  getClaimReviewer(kindId: string) {
    return this.registry.getClaimReviewer(kindId);
  }

  getActionTypes(kindId: string) {
    return this.registry.getActionTypes(kindId);
  }

  getActionExecutors(kindId: string) {
    return this.registry.getActionExecutors(kindId);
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