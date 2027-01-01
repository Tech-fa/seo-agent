import type { WorkspaceGuardSettings } from './guard/guard-settings';
import type {
  PreflightInput,
  PreflightOutcome,
  ProposeInput,
  ProposeOutcome,
  RevertInput,
  RevertOutcome,
} from './git.types';

export type { WorkspaceGuardSettings, WorkspaceExtraGuardRule } from './guard/guard-settings';
export type {
  PreflightOutcome,
  ProposeOutcome,
  RevertOutcome,
  GuardRefusal,
  GitWaitingReason,
} from './git.types';

export interface PatchGuardSettingsInput {
  current?: WorkspaceGuardSettings;
  patch: WorkspaceGuardSettings;
  mandatoryPackRuleIds?: string[];
}

/** Public contract for the `git` core module. */
export interface IGitService {
  readonly moduleId: 'git';

  preflight(input: PreflightInput): Promise<PreflightOutcome>;

  propose(input: ProposeInput): Promise<ProposeOutcome>;

  applyDraft(input: ProposeInput & { draftBranch: string }): Promise<ProposeOutcome>;

  applyApprovedRepoDraft(
    input: ProposeInput & { draftBranch: string },
  ): Promise<ProposeOutcome>;

  diffBetweenRefs(
    workspacePath: string,
    baseRef: string,
    headRef: string,
  ): Promise<string>;

  /** File content at HEAD, or null when it is not committed. */
  readCommittedFile(workspacePath: string, path: string): Promise<string | null>;

  deleteDraftBranch(workspacePath: string, publishBranch: string, draftBranch: string): Promise<void>;

  revert(input: RevertInput): Promise<RevertOutcome>;

  patchGuardSettings(
    input: PatchGuardSettingsInput,
  ):
    | { ok: true; settings: WorkspaceGuardSettings }
    | { ok: false; ruleId: string; reason: 'platform_rule' | 'mandatory_pack_rule' };
}