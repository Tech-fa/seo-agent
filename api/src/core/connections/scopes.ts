import type { PackConnectionRequirement } from '../sdk/pack-types';
import type { RegisteredAgentPack } from '../agents/registered-pack';
import { PLATFORM_GOOGLE_SCOPES } from './platform-scopes';

export function unionScopes(scopes: string[]): string[] {
  return [...new Set(scopes)].sort((a, b) => a.localeCompare(b));
}

export function requiredGoogleScopesFromPacks(
  enabledPacks: RegisteredAgentPack[],
): string[] {
  const fromPacks = enabledPacks.flatMap((pack) => {
    const connections = pack.manifest.requires.connections ?? [];
    return connections
      .filter((c) => c.provider === 'google')
      .flatMap((c) => c.scopes);
  });
  return unionScopes([...PLATFORM_GOOGLE_SCOPES, ...fromPacks]);
}

export function packsUsingProvider(
  enabledPacks: RegisteredAgentPack[],
  provider: string,
): string[] {
  return enabledPacks
    .filter((pack) =>
      (pack.manifest.requires.connections ?? []).some(
        (c) => c.provider === provider,
      ),
    )
    .map((pack) => pack.manifest.id)
    .sort();
}

export function requirementSatisfied(
  requirement: PackConnectionRequirement,
  grantedScopes: string[],
  status: 'missing' | 'connected' | 'reconnect_needed',
): boolean {
  if (status !== 'connected') {
    return false;
  }
  return requirement.scopes.every((scope) => grantedScopes.includes(scope));
}

export function connectionStatusFromScopes(
  grantedScopes: string[],
  requiredScopes: string[],
  hasRefreshToken: boolean,
): 'missing' | 'connected' | 'reconnect_needed' {
  if (!hasRefreshToken) {
    return 'missing';
  }
  const grantedSet = new Set(grantedScopes);
  const hasAll = requiredScopes.every((s) => grantedSet.has(s));
  return hasAll ? 'connected' : 'reconnect_needed';
}