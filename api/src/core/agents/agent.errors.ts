export const AgentErrorCode = {
  KIND_NOT_FOUND: 'AGENT_KIND_NOT_FOUND',
  KIND_CANNOT_ENABLE: 'AGENT_KIND_CANNOT_ENABLE',
} as const;

export type AgentErrorCode =
  (typeof AgentErrorCode)[keyof typeof AgentErrorCode];

export class AgentDomainError extends Error {
  constructor(
    readonly code: AgentErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'AgentDomainError';
  }
}