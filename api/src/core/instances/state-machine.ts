import { InstanceDomainError, InstanceErrorCode } from './instance.errors';
import type { InstanceState } from './instance.types';

const ALLOWED: Record<InstanceState['status'], InstanceState['status'][]> = {
  idle: ['running', 'waiting', 'paused', 'archived'],
  running: ['idle', 'waiting', 'paused', 'archived'],
  waiting: ['idle', 'paused', 'archived'],
  paused: ['idle', 'archived'],
  archived: [],
};

export function assertInstanceTransition(
  from: InstanceState,
  to: InstanceState,
): void {
  if (from.status === 'archived') {
    throw new InstanceDomainError(
      InstanceErrorCode.ARCHIVED,
      'An archived instance cannot change state',
    );
  }
  const allowed = ALLOWED[from.status];
  if (!allowed.includes(to.status)) {
    throw new InstanceDomainError(
      InstanceErrorCode.INVALID_STATE,
      `Cannot transition instance from ${from.status} to ${to.status}`,
    );
  }
}

export function transitionInstanceState(
  from: InstanceState,
  to: InstanceState,
): InstanceState {
  assertInstanceTransition(from, to);
  return to;
}