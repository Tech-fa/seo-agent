import type { InstanceProfile, ProfileField } from './instance.types';

export function applyUserProfilePatch(
  profile: InstanceProfile,
  patch: Record<string, unknown>,
): InstanceProfile {
  const next: InstanceProfile = { ...profile };
  for (const [key, value] of Object.entries(patch)) {
    const existing = next[key];
    next[key] = {
      value,
      manual: true,
      suggestion: existing?.manual ? existing.suggestion : existing?.suggestion,
    };
  }
  return next;
}

export function applyDiscoveryProfileWrite(
  profile: InstanceProfile,
  discovered: Record<string, unknown>,
): InstanceProfile {
  const next: InstanceProfile = { ...profile };
  for (const [key, value] of Object.entries(discovered)) {
    const existing: ProfileField | undefined = next[key];
    if (existing?.manual) {
      next[key] = {
        ...existing,
        suggestion: value,
      };
      continue;
    }
    next[key] = {
      value,
      manual: false,
    };
  }
  return next;
}

export function profileFieldValue(profile: InstanceProfile, key: string): unknown {
  return profile[key]?.value;
}