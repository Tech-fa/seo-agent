import { redactString } from '../../../core/sdk';

const MAX_ERROR_CHARS = 200;

/** What to store about a failed request, without tokens. */
export function errorText(cause: unknown): string {
  // Before cutting, so that no part of a token is left at the end.
  return redactString(cause instanceof Error ? cause.message : String(cause)).slice(0, MAX_ERROR_CHARS);
}

function httpStatus(cause: unknown): number {
  const { status, code } = (cause ?? {}) as Record<string, unknown>;
  return Number(status ?? code);
}

export function isQuotaError(cause: unknown): boolean {
  const { message } = (cause ?? {}) as Record<string, unknown>;
  return httpStatus(cause) === 429 || /quota|rate limit/i.test(String(message));
}

/** `sites` are the properties of the account: a misspelled one is not among them and can also give 400 or 404. */
export function isPropertyRefused(cause: unknown, property: string, sites: string[]): boolean {
  if (isQuotaError(cause)) {
    return false;
  }
  const status = httpStatus(cause);
  return status === 403 || ([400, 404].includes(status) && !sites.includes(property));
}
