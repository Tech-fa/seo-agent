import type { IStoreService } from '../store/store.service.interface';

/** When the effect of a change is measured. */
export interface PackChangeWindow {
  startAt: string;
  endAt: string;
  /** Google's first crawl after the change went live. Once known, it stays. */
  firstCrawlAt?: string;
}

/** Snapshot of a change record passed to pack evaluators. */
export interface PackChangeSnapshot {
  changeId: string;
  workspaceId: string;
  instanceId: string;
  kindId: string;
  changeKind: string;
  files: string[];
  targets: string[];
  commitSha: string;
  message: string;
  baseline?: Record<string, unknown>;
  liveAt?: string;
  window?: PackChangeWindow;
  pushed: boolean;
}

export interface PackChangeContext {
  store: IStoreService;
  workspaceId: string;
  instanceId: string;
  changeId: string;
  change: PackChangeSnapshot;
}

export type PackChangeVerdict = 'keep' | 'revert' | 'inconclusive';

export interface PackChangeEvidence {
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  summary?: string;
  [key: string]: unknown;
}

export type PackChangeVerdictOutcome =
  | PackChangeVerdict
  | {
      verdict: PackChangeVerdict;
      evidence?: PackChangeEvidence;
    };

export interface PackEvaluator {
  changeKind: string;
  /** Max deleted files allowed for this change kind (default 0). */
  maxDeletions?: number;
  /** Minutes between isLive checks (default 15). */
  liveCheckIntervalMinutes?: number;
  /** Hours before a change is marked stuck when not live (default 48). */
  liveTimeoutHours?: number;
  /** Local action type id for revert approval mode (default `change.revert`). */
  revertActionTypeId?: string;
  baseline: (ctx: PackChangeContext) => Promise<Record<string, unknown>>;
  isLive: (ctx: PackChangeContext) => Promise<boolean>;
  /** Asked again on every check until the window is over; `ctx.change.window` is the last answer. */
  window: (ctx: PackChangeContext) => Promise<PackChangeWindow>;
  verdict: (ctx: PackChangeContext) => Promise<PackChangeVerdictOutcome>;
}