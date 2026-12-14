import { Injectable, OnModuleInit } from '@nestjs/common';
import { loadAgentPacksFromDisk } from '../../load-agent-packs';
import { StoreService } from '../store/store.service';
import type { AgentKindListItem, IAgentsService } from './agents.service.interface';
import { AgentDomainError, AgentErrorCode } from './agent.errors';
import { PackRegistry } from './pack-registry';
import type { RegisteredAgentPack, RegisteredPackState } from './registered-pack';
import {
  AGENT_KINDS_COLLECTION,
  persistPackState,
  upsertSeedTasks,
  upsertSeedViews,
} from './seed-sync';

@Injectable()
export class AgentsService implements IAgentsService, OnModuleInit {
  readonly moduleId = 'agents' as const;

  private readonly registry = new PackRegistry();

  constructor(private readonly store: StoreService) {}

  async onModuleInit(): Promise<void> {
    const packs = await loadAgentPacksFromDisk();
    this.registry.registerAll(packs);
    this.syncAll();
  }

  private syncAll(): void {
    this.applyStoredEnabled();
    for (const pack of this.registry.listRegistered()) {
      this.syncPack(pack);
    }
    for (const state of this.registry.listStates()) {
      if (!this.registry.getRegistered(state.kindId)) {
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
      if (!registered) {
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

    return this.toListItem(next);
  }

  private toListItem(state: RegisteredPackState): AgentKindListItem {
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
      settingsSchema: pack
        ? this.registry.getSettingsSchema(state.kindId)
        : undefined,
      source: 'code' as const,
    };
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