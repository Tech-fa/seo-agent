export enum DataDefinedErrorCode {
  KIND_ID_INVALID = 'KIND_ID_INVALID',
  KIND_ID_EXISTS = 'KIND_ID_EXISTS',
  KIND_NOT_FOUND = 'KIND_NOT_FOUND',
  NOT_DATA_DEFINED = 'NOT_DATA_DEFINED',
  UNKNOWN_TOOL = 'UNKNOWN_TOOL',
  VALIDATION = 'VALIDATION',
}

export class DataDefinedDomainError extends Error {
  readonly code: DataDefinedErrorCode;
  readonly detail?: string;

  constructor(code: DataDefinedErrorCode, message: string, detail?: string) {
    super(message);
    this.name = 'DataDefinedDomainError';
    this.code = code;
    this.detail = detail;
  }
}