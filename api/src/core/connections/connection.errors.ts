export enum ConnectionErrorCode {
  PROVIDER_NOT_FOUND = 'PROVIDER_NOT_FOUND',
  CONNECT_IN_PROGRESS = 'CONNECT_IN_PROGRESS',
  CONNECT_FAILED = 'CONNECT_FAILED',
}

export class ConnectionDomainError extends Error {
  constructor(
    public readonly code: ConnectionErrorCode,
    message: string,
    public readonly extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ConnectionDomainError';
  }
}