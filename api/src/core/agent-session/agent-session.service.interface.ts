import type { SessionUpdate } from './acp.types';

export interface PromptRunResult {
  stopReason: string;
  updates: SessionUpdate[];
}

/** Public contract for the `agent-session` core module. */
export interface IAgentSessionService {
  readonly moduleId: 'agent-session';

  /** Open (lazy) the ACP process for an instance — called on instance.created. */
  scheduleInstanceSession(instanceId: string): void;

  /** Tear down the ACP process (workspace archive, etc.). */
  closeInstanceSession(instanceId: string): void;

  prompt(
    instanceId: string,
    runId: string,
    text: string,
  ): Promise<PromptRunResult>;

  cancelPrompt(instanceId: string): Promise<void>;
}