import type { DiffEntry } from '../git.types';
import { PLATFORM_GUARD_RULE_IDS } from './platform-rule-ids';

export interface WorkspaceExtraGuardRule {
  id: string;
  description?: string;
  pathGlob?: string;
  contentRegex?: string;
}

export interface WorkspaceGuardSettings {
  extraRules?: WorkspaceExtraGuardRule[];
  /** Ignored for platform and mandatory pack rules (FR-SAFE-05). */
  disabledRules?: string[];
}

export interface RuleDisableAttempt {
  ok: false;
  ruleId: string;
  reason: 'platform_rule' | 'mandatory_pack_rule';
}

export function applyGuardSettingsPatch(
  current: WorkspaceGuardSettings | undefined,
  patch: WorkspaceGuardSettings,
):
  | { ok: true; settings: WorkspaceGuardSettings }
  | RuleDisableAttempt {
  const next: WorkspaceGuardSettings = {
    extraRules: [...(current?.extraRules ?? [])],
    disabledRules: [...(current?.disabledRules ?? [])],
  };

  if (patch.extraRules) {
    for (const rule of patch.extraRules) {
      if (!next.extraRules!.some((r) => r.id === rule.id)) {
        next.extraRules!.push(rule);
      }
    }
  }

  if (patch.disabledRules) {
    for (const ruleId of patch.disabledRules) {
      if (PLATFORM_GUARD_RULE_IDS.includes(ruleId)) {
        return { ok: false, ruleId, reason: 'platform_rule' };
      }
      next.disabledRules!.push(ruleId);
    }
  }

  return { ok: true, settings: next };
}

export function assertCanDisablePackRule(
  ruleId: string,
  mandatory: boolean | undefined,
): RuleDisableAttempt | null {
  if (mandatory) {
    return { ok: false, ruleId, reason: 'mandatory_pack_rule' };
  }
  return null;
}

export function isRuleDisabled(
  settings: WorkspaceGuardSettings | undefined,
  ruleId: string,
): boolean {
  return settings?.disabledRules?.includes(ruleId) ?? false;
}

function globMatch(path: string, pattern: string): boolean {
  if (pattern === '**' || pattern === '**/*') return true;
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '§§')
    .replace(/\*/g, '[^/]*')
    .replace(/§§/g, '.*');
  const re = new RegExp(`^${escaped}$`);
  return re.test(path);
}

export function matchExtraRules(
  settings: WorkspaceGuardSettings | undefined,
  entries: DiffEntry[],
  unifiedDiff: string,
): { ruleId: string; message: string }[] {
  const refusals: { ruleId: string; message: string }[] = [];
  for (const rule of settings?.extraRules ?? []) {
    if (isRuleDisabled(settings, rule.id)) continue;
    const paths = entries.map((e) => e.path);
    if (rule.pathGlob) {
      const hit = paths.some((p) => globMatch(p, rule.pathGlob!));
      if (!hit) continue;
    }
    if (rule.contentRegex) {
      const re = new RegExp(rule.contentRegex);
      if (!re.test(unifiedDiff)) continue;
    }
    if (!rule.pathGlob && !rule.contentRegex) continue;
    refusals.push({
      ruleId: rule.id,
      message: rule.description ?? `Blocked by workspace rule ${rule.id}`,
    });
  }
  return refusals;
}