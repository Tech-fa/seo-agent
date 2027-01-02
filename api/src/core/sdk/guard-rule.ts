export type GuardDiffChange = 'added' | 'modified' | 'deleted' | 'renamed';

export interface GuardDiffEntry {
  path: string;
  previousPath?: string;
  change: GuardDiffChange;
}

/** Context passed to {@link GuardRule.inspect}. */
export interface GuardInspectContext {
  workspacePath: string;
  changeKind: string;
  paths: GuardDiffEntry[];
  /** Why the diff does not show the whole change, or null when it does. */
  diffProblem: string | null;
  isRevert: boolean;
}

export interface GuardRefusal {
  ruleId: string;
  message: string;
}

/**
 * Platform guard rule contract (FR-SAFE-01). Packs use {@link PackGuardRule} with `check`;
 * the git module adapts those into this shape.
 */
export interface GuardRule {
  id: string;
  description: string;
  mandatory?: boolean;
  inspect: (
    diff: string,
    ctx: GuardInspectContext,
  ) => GuardRefusal[] | Promise<GuardRefusal[]>;
}