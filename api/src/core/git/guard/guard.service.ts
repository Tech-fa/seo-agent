import type { PackGuardRule } from '../../sdk/pack-types';
import type { GuardInspectContext, GuardRefusal, GuardRule } from '../../sdk/guard-rule';
import type { DiffEntry } from '../git.types';
import {
  type WorkspaceGuardSettings,
  isRuleDisabled,
  matchExtraRules,
} from './guard-settings';
import { createPlatformGuardRules } from './platform-rules';

export interface RunGuardInput {
  workspacePath: string;
  changeKind: string;
  entries: DiffEntry[];
  unifiedDiff: string;
  diffProblem: string | null;
  isRevert: boolean;
  deletionAllowance: number;
  packRules: (PackGuardRule & { namespacedId: string })[];
  guardSettings?: WorkspaceGuardSettings;
  packGuard?: Omit<import('../../sdk/pack-types').PackGuardContext, 'diff' | 'workspacePath'>;
}

export class GuardService {
  inspectPackRule(
    rule: PackGuardRule & { namespacedId: string },
    unifiedDiff: string,
    workspacePath: string,
    packGuard?: Omit<import('../../sdk/pack-types').PackGuardContext, 'diff' | 'workspacePath'>,
  ): GuardRefusal | null {
    const ok = rule.check({
      diff: unifiedDiff,
      workspacePath,
      ...packGuard,
    });
    if (ok === true) return null;
    if (ok === false) {
      return {
        ruleId: rule.namespacedId,
        message: rule.description,
      };
    }
    return null;
  }

  async runGuard(input: RunGuardInput): Promise<GuardRefusal | null> {
    const ctx: GuardInspectContext = {
      workspacePath: input.workspacePath,
      changeKind: input.changeKind,
      paths: input.entries,
      diffProblem: input.diffProblem,
      isRevert: input.isRevert,
    };

    const platformRules = createPlatformGuardRules(input.deletionAllowance);
    const rules: GuardRule[] = [...platformRules];

    for (const packRule of input.packRules) {
      if (
        isRuleDisabled(input.guardSettings, packRule.namespacedId) &&
        !packRule.mandatory
      ) {
        continue;
      }
      rules.push({
        id: packRule.namespacedId,
        description: packRule.description,
        mandatory: packRule.mandatory,
        inspect: async (diff, inspectCtx) => {
          const result = packRule.check({
            diff,
            workspacePath: inspectCtx.workspacePath,
            entries: input.packGuard?.entries ?? input.entries,
            changeKind: inspectCtx.changeKind,
            instanceProfile: input.packGuard?.instanceProfile,
            guardSupplement: input.packGuard?.guardSupplement,
          });
          const passed = result instanceof Promise ? await result : result;
          if (passed) return [];
          return [
            {
              ruleId: packRule.namespacedId,
              message: packRule.description,
            },
          ];
        },
      });
    }

    for (const rule of rules) {
      if (isRuleDisabled(input.guardSettings, rule.id) && !rule.mandatory) {
        continue;
      }
      const refusals = await rule.inspect(input.unifiedDiff, ctx);
      if (refusals.length > 0) {
        return refusals[0] ?? null;
      }
    }

    const extra = matchExtraRules(
      input.guardSettings,
      input.entries,
      input.unifiedDiff,
    );
    if (extra.length > 0) {
      return extra[0] ?? null;
    }

    return null;
  }
}