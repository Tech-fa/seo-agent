export type PassChoiceFailure = 'invalid_choice' | 'timeout' | 'interrupted';

export interface PassChoiceSuccess {
  ok: true;
  taskId: string;
  reason: string;
}

export interface PassChoiceError {
  ok: false;
  code: PassChoiceFailure;
  message: string;
}

export type PassChoiceResult = PassChoiceSuccess | PassChoiceError;

export interface ActivePassContext {
  runId: string;
  phase: 'choice' | 'task';
  eligibleTaskIds: Set<string>;
  choiceRetryUsed: boolean;
  choicePromise: Promise<PassChoiceResult>;
  resolveChoice: (result: PassChoiceResult) => void;
  /** Set for git.propose during a pass on a git workspace. */
  workspacePath?: string;
  publishBranch?: string;
  buildCommand?: string;
  originUrl?: string | null;
  taskId?: string;
  needsApproval?: boolean;
}

export class PassContextStore {
  private readonly byInstance = new Map<string, ActivePassContext>();

  get(instanceId: string): ActivePassContext | undefined {
    return this.byInstance.get(instanceId);
  }

  beginChoice(
    instanceId: string,
    runId: string,
    eligibleTaskIds: string[],
  ): Promise<PassChoiceResult> {
    let resolveChoice!: (result: PassChoiceResult) => void;
    const choicePromise = new Promise<PassChoiceResult>((resolve) => {
      resolveChoice = resolve;
    });
    const ctx: ActivePassContext = {
      runId,
      phase: 'choice',
      eligibleTaskIds: new Set(eligibleTaskIds),
      choiceRetryUsed: false,
      choicePromise,
      resolveChoice,
    };
    this.byInstance.set(instanceId, ctx);
    return choicePromise;
  }

  markTaskPhase(instanceId: string): void {
    const ctx = this.byInstance.get(instanceId);
    if (ctx) {
      ctx.phase = 'task';
    }
  }

  clear(instanceId: string): void {
    this.byInstance.delete(instanceId);
  }

  markNeedsApproval(instanceId: string): void {
    const ctx = this.byInstance.get(instanceId);
    if (ctx) {
      ctx.needsApproval = true;
    }
  }

  consumeNeedsApproval(instanceId: string): boolean {
    const ctx = this.byInstance.get(instanceId);
    if (!ctx?.needsApproval) {
      return false;
    }
    ctx.needsApproval = false;
    return true;
  }

  handleChoose(
    instanceId: string,
    input: { taskId?: string; reason?: string },
  ): { ok: true } | { ok: false; retry: boolean; message: string } {
    const ctx = this.byInstance.get(instanceId);
    if (!ctx || ctx.phase !== 'choice') {
      return {
        ok: false,
        retry: false,
        message: 'No active choice phase',
      };
    }

    const taskId = String(input.taskId ?? '');
    const reason = String(input.reason ?? '').trim();
    if (!taskId || !reason) {
      return this.refuseChoice(instanceId, ctx, 'taskId and reason are required');
    }
    if (!ctx.eligibleTaskIds.has(taskId)) {
      return this.refuseChoice(
        instanceId,
        ctx,
        `Task ${taskId} is not eligible`,
      );
    }

    ctx.resolveChoice({ ok: true, taskId, reason });
    ctx.phase = 'task';
    return { ok: true };
  }

  failChoice(instanceId: string, code: PassChoiceFailure, message: string): void {
    const ctx = this.byInstance.get(instanceId);
    if (!ctx) {
      return;
    }
    ctx.resolveChoice({ ok: false, code, message });
    this.byInstance.delete(instanceId);
  }

  private refuseChoice(
    instanceId: string,
    ctx: ActivePassContext,
    message: string,
  ): { ok: false; retry: boolean; message: string } {
    if (!ctx.choiceRetryUsed) {
      ctx.choiceRetryUsed = true;
      return { ok: false, retry: true, message };
    }
    ctx.resolveChoice({
      ok: false,
      code: 'invalid_choice',
      message,
    });
    this.byInstance.delete(instanceId);
    return { ok: false, retry: false, message };
  }
}