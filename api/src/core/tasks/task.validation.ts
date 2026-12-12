import { assertLocalName } from '../agents/namespacing';
import { MAX_INSTRUCTIONS_LENGTH } from './task.types';
import { TaskDomainError, TaskErrorCode } from './task.errors';

export interface TaskWriteInput {
  name: string;
  group?: string;
  instructions: string;
  doneLooksLike?: string;
  allowedTools?: string[];
  limits?: {
    cooldownHours?: number;
    budgetKey?: string;
    actionType?: string;
    requiresData?: string[];
  };
  enabled?: boolean;
}

export function validateTaskWrite(input: TaskWriteInput): void {
  const issues: { path: string; message: string }[] = [];

  const name = input.name?.trim() ?? '';
  if (!name) {
    issues.push({ path: 'name', message: 'Name is required' });
  }

  const instructions = input.instructions ?? '';
  if (instructions.length > MAX_INSTRUCTIONS_LENGTH) {
    issues.push({
      path: 'instructions',
      message: `Instructions must be at most ${MAX_INSTRUCTIONS_LENGTH} characters`,
    });
  }

  if (issues.length > 0) {
    throw new TaskDomainError(
      TaskErrorCode.VALIDATION,
      'Task validation failed',
      { issues },
    );
  }
}

export function validateNewTaskSlug(slug: string): void {
  if (!assertLocalName(slug)) {
    throw new TaskDomainError(
      TaskErrorCode.VALIDATION,
      'Slug must be a valid local name',
      { issues: [{ path: 'slug', message: 'Invalid slug' }] },
    );
  }
}