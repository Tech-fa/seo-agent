import type {
  PackChangeContext,
  PackEvaluator,
  PackChangeVerdictOutcome,
} from '../sdk/evaluator';
import type { ChangeRecord } from './change.types';
import { liveCheckIntervalMs, liveTimeoutMs, normalizeVerdictOutcome } from './evaluator-runtime';

export interface LifecycleTickResult {
  record: ChangeRecord;
  called?: {
    isLive?: boolean;
    window?: boolean;
    verdict?: boolean;
  };
  verdictOutcome?: PackChangeVerdictOutcome;
}

export async function advanceChangeLifecycle(
  record: ChangeRecord,
  evaluator: PackEvaluator,
  ctx: PackChangeContext,
  nowMs: number,
): Promise<LifecycleTickResult> {
  if (!record.pushed || record.state === 'draft') {
    return { record };
  }
  if (record.state === 'complete' || record.state === 'revert_pending') {
    return { record };
  }

  const called: LifecycleTickResult['called'] = {};
  let next = { ...record };

  if (next.state === 'stuck') {
    return { record: next };
  }

  if (next.state === 'pending_live') {
    const started = Date.parse(
      next.liveChecksStartedAt ?? next.recordedAt,
    );
    const timeoutMs = liveTimeoutMs(evaluator);
    if (nowMs - started >= timeoutMs) {
      return {
        record: {
          ...next,
          state: 'stuck',
          stuckReason: 'live_timeout',
        },
      };
    }
    const nextCheck = Date.parse(next.nextLiveCheckAt ?? '0');
    if (nowMs < nextCheck) {
      return { record: next };
    }
    called.isLive = true;
    const live = await evaluator.isLive(ctx);
    const interval = liveCheckIntervalMs(evaluator);
    if (live) {
      next = {
        ...next,
        liveAt: new Date(nowMs).toISOString(),
        state: 'observing',
      };
      ctx = { ...ctx, change: { ...ctx.change, liveAt: next.liveAt } };
      called.window = true;
      const window = await evaluator.window(ctx);
      next.window = window;
      ctx = { ...ctx, change: { ...ctx.change, window } };
    } else {
      next = {
        ...next,
        nextLiveCheckAt: new Date(nowMs + interval).toISOString(),
      };
      return { record: next, called };
    }
  }

  if (next.state === 'observing') {
    let window = next.window;
    // A window that is over stays as it is, or a late answer would open it again.
    if (!window || nowMs < Date.parse(window.endAt)) {
      called.window = true;
      window = await evaluator.window(ctx);
    }
    next = { ...next, window };
    ctx = {
      ...ctx,
      change: { ...ctx.change, window, liveAt: next.liveAt },
    };
    const endMs = Date.parse(window.endAt);
    if (nowMs >= endMs) {
      next = { ...next, state: 'verdict_pending' };
    } else {
      return { record: next, called };
    }
  }

  if (next.state === 'verdict_pending') {
    called.verdict = true;
    const outcome = await evaluator.verdict(ctx);
    const normalized = normalizeVerdictOutcome(outcome);
    next = {
      ...next,
      verdict: normalized.verdict,
      verdictAt: new Date(nowMs).toISOString(),
      evidence: normalized.evidence ?? next.evidence,
      state: 'complete',
    };
    return { record: next, called, verdictOutcome: outcome };
  }

  return { record: next, called };
}

/** Fast path for default evaluator: live at push, immediate keep. */
export function finalizeDefaultPushedChange(
  record: ChangeRecord,
  nowIso: string,
): ChangeRecord {
  return {
    ...record,
    liveAt: nowIso,
    window: { startAt: nowIso, endAt: nowIso },
    state: 'complete',
    verdict: 'keep',
  };
}

export function initialStateForCommit(input: {
  pushed: boolean;
  useDefaultFastPath: boolean;
  nowIso: string;
}): Pick<ChangeRecord, 'state' | 'liveAt' | 'window' | 'verdict' | 'nextLiveCheckAt' | 'liveChecksStartedAt'> {
  if (!input.pushed) {
    return { state: 'draft' };
  }
  if (input.useDefaultFastPath) {
    return {
      state: 'complete',
      liveAt: input.nowIso,
      window: { startAt: input.nowIso, endAt: input.nowIso },
      verdict: 'keep',
    };
  }
  return {
    state: 'pending_live',
    liveChecksStartedAt: input.nowIso,
    nextLiveCheckAt: input.nowIso,
  };
}