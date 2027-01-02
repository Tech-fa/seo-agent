import type { InstanceState } from '../instances/instance.types';

export interface WaitEpisode {
  id: string;
  reason: string;
  alertSent: boolean;
  startedAt: string;
}

export const ALERTABLE_WAIT_REASONS = new Set([
  'login',
  'second_factor',
  'captcha',
  'needsYou',
  'reconnect',
  'session_unstable',
  'no_property',
]);

export function isAlertableWait(state: InstanceState): state is {
  status: 'waiting';
  reason: string;
  detail?: string;
} {
  return (
    state.status === 'waiting' && ALERTABLE_WAIT_REASONS.has(state.reason)
  );
}

export const BROWSER_WAIT_REASONS = new Set(['login', 'second_factor', 'captcha']);