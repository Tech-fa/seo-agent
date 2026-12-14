import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { AgentDomainError, AgentErrorCode } from './agent.errors';

export function toAgentHttpException(error: unknown): never {
  if (!(error instanceof AgentDomainError)) {
    throw error;
  }

  const body = { code: error.code, message: error.message };

  switch (error.code) {
    case AgentErrorCode.KIND_NOT_FOUND:
      throw new NotFoundException(body);
    case AgentErrorCode.KIND_CANNOT_ENABLE:
      throw new ConflictException(body);
    default:
      throw new BadRequestException(body);
  }
}