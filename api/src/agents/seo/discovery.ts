import Ajv from 'ajv';
import type { PackEligibilityContext } from '../../core/sdk';
import { seoDiscoveryProfileSchema } from './profile-schema';
import type { SeoDiscoveryProfile } from './profile.types';
const ajv = new Ajv({ allErrors: true, strict: false });
const validateProfile = ajv.compile(seoDiscoveryProfileSchema);

export function validateSeoDiscoveryProfile(data: unknown): boolean {
  return validateProfile(data) as boolean;
}

export function profileValidationErrors(data: unknown): string[] {
  validateProfile(data);
  return (validateProfile.errors ?? []).map(
    (e) => `${e.instancePath || '/'} ${e.message ?? 'invalid'}`,
  );
}

export const REDISCOVERY_FILE_THRESHOLD = 20;

export function changedFilesSinceDiscoveryFromInstance(
  profile: Record<string, { value?: unknown }> | undefined,
): number {
  const field = profile?.changedFilesSinceDiscovery?.value;
  return typeof field === 'number' ? field : 0;
}

export function isRediscoveryEligible(changedFiles: number): boolean {
  return changedFiles > REDISCOVERY_FILE_THRESHOLD;
}

export function rediscoveryEligibilityRule(
  ctx: PackEligibilityContext,
): boolean {
  if (!ctx.taskId.endsWith('.rediscover-site')) {
    return true;
  }
  const doc = ctx.store.get('instances', ctx.instanceId);
  const profile = doc?.profile as Record<string, { value?: unknown }> | undefined;
  return isRediscoveryEligible(changedFilesSinceDiscoveryFromInstance(profile));
}

export function exampleDiscoveryProfile(): SeoDiscoveryProfile {
  return {
    domain: {
      value: 'https://example.com',
      evidence: [{ kind: 'canonical', detail: 'https://example.com/' }],
    },
    framework: 'static',
    rendering: 'static',
    sources: {
      titles: ['index.html'],
      meta: ['index.html'],
      canonical: ['index.html'],
      jsonld: ['index.html'],
      links: ['index.html'],
      sitemap: ['sitemap.xml'],
    },
    buildCommand: 'npm run build',
    pages: [{ path: '/', sourceFiles: ['index.html'] }],
  };
}