import { Injectable, OnModuleInit } from '@nestjs/common';
import { loadAgentPacksFromDisk } from '../../load-agent-packs';
import { StoreService } from '../store/store.service';
import type { AgentKindListItem, IAgentsService } from './agents.service.interface';
import { PackRegistry } from './pack-registry';
import type { RegisteredAgentPack, RegisteredPackState } from './registered-pack';
import { persistPackState, upsertSeedTasks, upsertSeedViews } from './seed-sync';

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
    for (const pack of this.registry.listEnabled()) {
      this.syncPack(pack);
    }
    for (const state of this.registry.listStates()) {
      if (!state.enabled) {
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
        source: 'code' as const,
      };
    });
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