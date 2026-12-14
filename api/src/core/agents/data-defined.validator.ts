import { assertKindId, assertLocalName } from './namespacing';
import type { PackRegistry } from './pack-registry';
import { shareableToolNames } from './shareable-tools';
import {
  DataDefinedDomainError,
  DataDefinedErrorCode,
} from './data-defined.errors';
import type { DataDefinedKindWriteInput } from './data-defined.types';
import { MAX_INSTRUCTIONS_LENGTH } from '../tasks/task.types';

export function validateDataDefinedWrite(
  input: DataDefinedKindWriteInput,
  registry: PackRegistry,
  options: { allowExistingId?: string } = {},
): void {
  if (!assertKindId(input.id)) {
    throw new DataDefinedDomainError(
      DataDefinedErrorCode.KIND_ID_INVALID,
      `Invalid agent kind id: ${input.id}`,
    );
  }

  if (input.id !== options.allowExistingId && registry.getState(input.id)) {
    throw new DataDefinedDomainError(
      DataDefinedErrorCode.KIND_ID_EXISTS,
      `Agent kind already exists: ${input.id}`,
    );
  }

  if (!input.name?.trim()) {
    throw new DataDefinedDomainError(
      DataDefinedErrorCode.VALIDATION,
      'Name is required',
    );
  }
  if (!input.rolePrompt?.trim()) {
    throw new DataDefinedDomainError(
      DataDefinedErrorCode.VALIDATION,
      'Role prompt is required',
    );
  }

  if (!input.tasks?.length) {
    throw new DataDefinedDomainError(
      DataDefinedErrorCode.VALIDATION,
      'At least one task is required',
    );
  }

  const allowed = shareableToolNames(registry);
  for (const task of input.tasks) {
    if (!assertLocalName(task.slug)) {
      throw new DataDefinedDomainError(
        DataDefinedErrorCode.VALIDATION,
        `Invalid task slug: ${task.slug}`,
      );
    }
    if (!task.name?.trim()) {
      throw new DataDefinedDomainError(
        DataDefinedErrorCode.VALIDATION,
        'Each task needs a name',
      );
    }
    if (task.instructions.length > MAX_INSTRUCTIONS_LENGTH) {
      throw new DataDefinedDomainError(
        DataDefinedErrorCode.VALIDATION,
        `Task ${task.slug} instructions exceed ${MAX_INSTRUCTIONS_LENGTH} characters`,
      );
    }
    for (const toolName of task.allowedTools ?? []) {
      if (!allowed.has(toolName)) {
        throw new DataDefinedDomainError(
          DataDefinedErrorCode.UNKNOWN_TOOL,
          `Unknown or non-shareable tool: ${toolName}`,
          toolName,
        );
      }
    }
  }
}