import { HttpException, HttpStatus } from '@nestjs/common';

export const WorkspaceErrorCode = {
  PATH_NOT_FOUND: 'WORKSPACE_PATH_NOT_FOUND',
  PATH_ALREADY_ADDED: 'WORKSPACE_PATH_ALREADY_ADDED',
  NOT_FOUND: 'WORKSPACE_NOT_FOUND',
  ARCHIVED: 'WORKSPACE_ARCHIVED',
  INVALID_STATE: 'WORKSPACE_INVALID_STATE',
  WRITE_LOCK_HELD: 'WORKSPACE_WRITE_LOCK_HELD',
} as const;

export type WorkspaceErrorCode =
  (typeof WorkspaceErrorCode)[keyof typeof WorkspaceErrorCode];

export class WorkspaceHttpException extends HttpException {
  readonly code: WorkspaceErrorCode;

  constructor(
    code: WorkspaceErrorCode,
    message: string,
    status = HttpStatus.BAD_REQUEST,
    extra?: Record<string, unknown>,
  ) {
    super({ code, message, ...extra }, status);
    this.code = code;
  }
}

export class WorkspaceDomainError extends Error {
  readonly code: WorkspaceErrorCode;
  readonly extra?: Record<string, unknown>;

  constructor(
    code: WorkspaceErrorCode,
    message: string,
    extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'WorkspaceDomainError';
    this.code = code;
    this.extra = extra;
  }
}

export function toWorkspaceHttpException(error: unknown): WorkspaceHttpException {
  if (error instanceof WorkspaceHttpException) {
    return error;
  }
  if (error instanceof WorkspaceDomainError) {
    const status =
      error.code === WorkspaceErrorCode.NOT_FOUND
        ? HttpStatus.NOT_FOUND
        : HttpStatus.BAD_REQUEST;
    return new WorkspaceHttpException(
      error.code,
      error.message,
      status,
      error.extra,
    );
  }
  throw error;
}