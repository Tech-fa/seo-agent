import { HttpException, HttpStatus } from '@nestjs/common';

export const InstanceErrorCode = {
  NOT_FOUND: 'INSTANCE_NOT_FOUND',
  KIND_NOT_FOUND: 'INSTANCE_KIND_NOT_FOUND',
  KIND_DISABLED: 'INSTANCE_KIND_DISABLED',
  REQUIREMENTS_NOT_MET: 'INSTANCE_REQUIREMENTS_NOT_MET',
  DUPLICATE_KIND: 'INSTANCE_DUPLICATE_KIND_ON_WORKSPACE',
  WORKSPACE_NOT_FOUND: 'INSTANCE_WORKSPACE_NOT_FOUND',
  WORKSPACE_ARCHIVED: 'INSTANCE_WORKSPACE_ARCHIVED',
  SETTINGS_INVALID: 'INSTANCE_SETTINGS_INVALID',
  INVALID_STATE: 'INSTANCE_INVALID_STATE',
  ARCHIVED: 'INSTANCE_ARCHIVED',
} as const;

export type InstanceErrorCode =
  (typeof InstanceErrorCode)[keyof typeof InstanceErrorCode];

export class InstanceHttpException extends HttpException {
  readonly code: InstanceErrorCode;

  constructor(
    code: InstanceErrorCode,
    message: string,
    status = HttpStatus.BAD_REQUEST,
    extra?: Record<string, unknown>,
  ) {
    super({ code, message, ...extra }, status);
    this.code = code;
  }
}

export class InstanceDomainError extends Error {
  readonly code: InstanceErrorCode;
  readonly extra?: Record<string, unknown>;

  constructor(
    code: InstanceErrorCode,
    message: string,
    extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'InstanceDomainError';
    this.code = code;
    this.extra = extra;
  }
}

export function toInstanceHttpException(error: unknown): InstanceHttpException {
  if (error instanceof InstanceHttpException) {
    return error;
  }
  if (error instanceof InstanceDomainError) {
    const status =
      error.code === InstanceErrorCode.NOT_FOUND
        ? HttpStatus.NOT_FOUND
        : HttpStatus.BAD_REQUEST;
    return new InstanceHttpException(
      error.code,
      error.message,
      status,
      error.extra,
    );
  }
  throw error;
}