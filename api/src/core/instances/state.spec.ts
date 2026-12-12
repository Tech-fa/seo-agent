import { InstanceDomainError, InstanceErrorCode } from './instance.errors';
import { assertInstanceTransition, transitionInstanceState } from './state-machine';
import type { InstanceState } from './instance.types';

describe('instance state machine (AC-3, FR-INS-03)', () => {
  it('allows idle, running, waiting, idle, paused, archived', () => {
    let state: InstanceState = { status: 'idle' };
    state = transitionInstanceState(state, {
      status: 'running',
      taskId: 'task-1',
    });
    expect(state.status).toBe('running');

    state = transitionInstanceState(state, {
      status: 'waiting',
      reason: 'login',
      detail: 'https://example.com/login',
    });
    expect(state.status).toBe('waiting');

    state = transitionInstanceState(state, { status: 'idle' });
    expect(state.status).toBe('idle');

    state = transitionInstanceState(state, { status: 'paused' });
    expect(state.status).toBe('paused');

    state = transitionInstanceState(state, { status: 'archived' });
    expect(state.status).toBe('archived');
  });

  it('refuses running from paused', () => {
    const paused: InstanceState = { status: 'paused' };
    try {
      assertInstanceTransition(paused, {
        status: 'running',
        taskId: 'task-2',
      });
    } catch (error) {
      expect(error).toBeInstanceOf(InstanceDomainError);
      expect((error as InstanceDomainError).code).toBe(
        InstanceErrorCode.INVALID_STATE,
      );
      return;
    }
    throw new Error('expected invalid transition');
  });
});