import { PackRegistry } from './pack-registry';
import {
  badIdPack,
  sdkV2Pack,
  toolWithoutSchemaPack,
} from '../../../test/packs/broken-packs';
import { testPack } from '../../../test/packs/test-pack';

describe('PackRegistry (AC-1, AC-4)', () => {
  let registry: PackRegistry;

  beforeEach(() => {
    registry = new PackRegistry();
  });

  it('registers the test pack with every contribution reachable through getters', () => {
    registry.registerAll([testPack, badIdPack, toolWithoutSchemaPack]);

    const pack = registry.getRegistered('test-pack');
    expect(pack).not.toBeNull();
    expect(pack!.contributions.tools.map((t) => t.namespacedName)).toEqual(
      expect.arrayContaining(['test-pack.echo', 'test-pack.write']),
    );
    expect(registry.getSeedTasks('test-pack')).toHaveLength(1);
    expect(registry.getSummaryProviders('test-pack')).toHaveLength(1);
    expect(registry.getHeadlineProvider('test-pack')).toBeDefined();
    expect(registry.getGuardRules('test-pack')).toHaveLength(2);
    expect(registry.getActionTypes('test-pack').length).toBeGreaterThanOrEqual(1);
    expect(registry.getActionExecutors('test-pack')).toHaveLength(1);
    expect(registry.getBudgets('test-pack')).toHaveLength(1);
    expect(registry.getEvaluators('test-pack')).toHaveLength(1);
    expect(registry.getSeedViews('test-pack')).toHaveLength(1);
    expect(registry.getViewableCollections('test-pack')).toHaveLength(1);
    expect(registry.getJobs('test-pack')).toHaveLength(1);
    expect(registry.getEligibilityRules('test-pack')).toHaveLength(1);
    expect(registry.getSettingsSchema('test-pack')).toBeDefined();
    expect(registry.getDiscoveryTaskSlug('test-pack')).toBe('sample_task');

    const badId = registry.getState('BAD_ID');
    expect(badId?.enabled).toBe(false);
    expect(badId?.problems.length).toBeGreaterThan(0);

    const noSchema = registry.getState('no-schema');
    expect(noSchema?.enabled).toBe(false);
    expect(
      noSchema?.problems.some((p) => p.includes('inputSchema')),
    ).toBe(true);

    expect(registry.getRegistered('test-pack')).not.toBeNull();
  });

  it('disables a pack that declares a future SDK version', () => {
    registry.register(sdkV2Pack);
    const state = registry.getState('future');
    expect(state?.enabled).toBe(false);
    expect(
      state?.problems.some((p) => p.includes('SDK version mismatch')),
    ).toBe(true);
  });

  it.each(['', 'a b', 'a.b', 'a/b', '../a', 'a;b', 'a\n', '__proto__', 'Upper', '1a', 'a'.repeat(64)])(
    'refuses the unsafe tool name %j',
    (name) => {
      const [tool] = testPack.tools!;

      const state = registry.register({ ...testPack, tools: [{ ...tool!, name }] });

      expect(state).toMatchObject({
        enabled: false,
        problems: ['tools[0].name must be a valid local name'],
      });
    },
  );

  it('refuses an unsafe task name', () => {
    const [task] = testPack.seedTasks!;

    const state = registry.register({ ...testPack, seedTasks: [{ ...task!, slug: '../task' }] });

    expect(state).toMatchObject({
      enabled: false,
      problems: ['seedTasks[0].slug must be a valid local name'],
    });
  });
});
