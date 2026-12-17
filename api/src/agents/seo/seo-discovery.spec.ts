import Ajv from 'ajv';
import {
  exampleDiscoveryProfile,
  isRediscoveryEligible,
  profileValidationErrors,
  rediscoveryEligibilityRule,
  validateSeoDiscoveryProfile,
} from './discovery';
import { seoProfileSchema } from './profile-schema';

describe('seo discovery (AC-4)', () => {
  it('refuses invalid discovery profile payloads', () => {
    expect(
      validateSeoDiscoveryProfile({ ...exampleDiscoveryProfile(), domain: { value: 'x' } }),
    ).toBe(false);
    expect(profileValidationErrors({ rendering: 'unknown' }).length).toBeGreaterThan(0);
    expect(
      validateSeoDiscoveryProfile({
        ...exampleDiscoveryProfile(),
        pages: [{ path: '/empty', sourceFiles: [] }],
      }),
    ).toBe(false);
  });

  it('validates profile.write wrapper schema', () => {
    const ajv = new Ajv({ allErrors: true, strict: false });
    const validate = ajv.compile(seoProfileSchema);
    expect(
      validate({ seoDiscovery: exampleDiscoveryProfile() }),
    ).toBe(true);
  });

  it('gates rediscovery on changed file count', () => {
    expect(isRediscoveryEligible(25)).toBe(true);
    expect(isRediscoveryEligible(5)).toBe(false);
    const store = {
      get: () => ({
        profile: { changedFilesSinceDiscovery: { value: 25 } },
      }),
    };
    expect(
      rediscoveryEligibilityRule({
        store: store as never,
        workspaceId: 'w',
        instanceId: 'i',
        taskId: 'seo.rediscover-site',
      }),
    ).toBe(true);
    expect(
      rediscoveryEligibilityRule({
        store: {
          get: () => ({
            profile: { changedFilesSinceDiscovery: { value: 5 } },
          }),
        } as never,
        workspaceId: 'w',
        instanceId: 'i',
        taskId: 'seo.rediscover-site',
      }),
    ).toBe(false);
    expect(
      rediscoveryEligibilityRule({
        store: store as never,
        workspaceId: 'w',
        instanceId: 'i',
        taskId: 'seo.crawl-site',
      }),
    ).toBe(true);
  });
});