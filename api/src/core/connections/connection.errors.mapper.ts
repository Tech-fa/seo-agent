import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { ConnectionDomainError, ConnectionErrorCode } from './connection.errors';

export function toConnectionHttpException(error: unknown): never {
  if (!(error instanceof ConnectionDomainError)) {
    throw error;
  }
  const body = {
    code: error.code,
    message: error.message,
    ...error.extra,
  };
  switch (error.code) {
    case ConnectionErrorCode.PROVIDER_NOT_FOUND:
      throw new NotFoundException(body);
    case ConnectionErrorCode.CONNECT_IN_PROGRESS:
      throw new ConflictException(body);
    case ConnectionErrorCode.CONNECT_FAILED:
      throw new BadRequestException(body);
    default:
      throw new BadRequestException(body);
  }
}