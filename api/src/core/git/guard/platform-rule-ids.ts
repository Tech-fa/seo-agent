/** Platform guard rules (FR-SAFE-01). Cannot be disabled (FR-SAFE-05). */
export const PLATFORM_GUARD_RULE = {
  PATHS_IN_WORKSPACE: 'platform.paths-in-workspace',
  SECRETS: 'platform.secrets',
  DELETIONS: 'platform.deletions',
  GIT_METADATA: 'platform.git-metadata',
  LOCKFILE_ONLY: 'platform.lockfile-only',
  READABLE_DIFF: 'platform.readable-diff',
} as const;

export const PLATFORM_GUARD_RULE_IDS: readonly string[] = Object.values(
  PLATFORM_GUARD_RULE,
);