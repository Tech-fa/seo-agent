import { HttpException, HttpStatus } from '@nestjs/common';

export const TaskErrorCode = {
  NOT_FOUND: 'TASK_NOT_FOUND',
  VALIDATION: 'TASK_VALIDATION_FAILED',
  KIND_NOT_FOUND: 'TASK_KIND_NOT_FOUND',
  DUPLICATE_SLUG: 'TASK_DUPLICATE_ID',
} as const;

export type TaskErrorCode = (typeof TaskErrorCode)[keyof typeof TaskErrorCode];

export class TaskHttpException extends HttpException {
  readonly code: TaskErrorCode;

  constructor(
    code: TaskErrorCode,
    message: string,
    status = HttpStatus.BAD_REQUEST,
    extra?: Record<string, unknown>,
  ) {
    super({ code, message, ...extra }, status);
    this.code = code;
  }
}

export class TaskDomainError extends Error {
  readonly code: TaskErrorCode;
  readonly extra?: Record<string, unknown>;

  constructor(
    code: TaskErrorCode,
    message: string,
    extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'TaskDomainError';
    this.code = code;
    this.extra = extra;
  }
}

export function toTaskHttpException(error: unknown): TaskHttpException {
  if (error instanceof TaskHttpException) {
    return error;
  }
  if (error instanceof TaskDomainError) {
    const status =
      error.code === TaskErrorCode.NOT_FOUND
        ? HttpStatus.NOT_FOUND
        : HttpStatus.BAD_REQUEST;
    return new TaskHttpException(
      error.code,
      error.message,
      status,
      error.extra,
    );
  }
  throw error;
}