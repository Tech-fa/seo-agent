import { PackRegistry } from '../agents/pack-registry';
import { PLATFORM_GUARD_RULE } from './guard/platform-rule-ids';
import { applyGuardSettingsPatch, matchExtraRules } from './guard/guard-settings';
import { GitSettingsWatch } from './git-settings-watch';
import { GitService } from './git.service';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import { EventsService } from '../store/events.service';
import { AgentsService } from '../agents/agents.service';
import { ChangesService } from '../changes/changes.service';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { testPack } from '../../../test/packs/test-pack';

describe('guard rules settings (AC-6)', () => {
  let gitService: GitService;

  beforeEach(() => {
    const dir = mkdtempSync(join(tmpdir(), 'guard-rules-'));
    const sqlite = new SqliteStore(join(dir, 'store.sqlite'));
    const store = new StoreService();
    store.attachForTests(sqlite);
    const events = new EventsService();
    events.attachForTests(sqlite);
    const agents = new AgentsService(store);
    agents.registerPackForTests(testPack);
    gitService = new GitService(agents, new ChangesService(), events, store, new GitSettingsWatch(events));
  });

  it('refuses disabling a platform rule', () => {
    const result = gitService.patchGuardSettings({
      patch: { disabledRules: [PLATFORM_GUARD_RULE.SECRETS] },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('platform_rule');
    }
  });

  it('refuses disabling a mandatory pack rule', () => {
    const registry = new PackRegistry();
    registry.register(testPack);
    const mandatoryId = registry.getGuardRules('test-pack').find((r) => r.mandatory)
      ?.namespacedId;
    expect(mandatoryId).toBeDefined();

    const result = gitService.patchGuardSettings({
      patch: { disabledRules: [mandatoryId!] },
      mandatoryPackRuleIds: [mandatoryId!],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('mandatory_pack_rule');
    }
  });

  it('enforces an added workspace rule', () => {
    const patched = applyGuardSettingsPatch(undefined, {
      extraRules: [
        {
          id: 'no-secret-word',
          pathGlob: '**/*',
          contentRegex: 'BLOCKME',
          description: 'Blocked keyword',
        },
      ],
    });
    expect(patched.ok).toBe(true);
    if (!patched.ok) return;

    const refusals = matchExtraRules(
      patched.settings,
      [{ path: 'foo.txt', change: 'modified' }],
      'line with BLOCKME',
    );
    expect(refusals).toHaveLength(1);
    expect(refusals[0]?.ruleId).toBe('no-secret-word');
  });
});