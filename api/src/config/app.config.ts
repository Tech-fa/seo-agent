import { homedir } from 'node:os';
import { join } from 'node:path';

export const LISTEN_HOST = '127.0.0.1' as const;

export function resolveAppHome(): string {
  const fromEnv = process.env.APP_HOME?.trim();
  if (fromEnv) {
    return fromEnv;
  }
  return join(homedir(), '.agent-platform');
}

export function storeDatabasePath(appHome = resolveAppHome()): string {
  return join(appHome, 'store.sqlite');
}

export function resolvePort(): number {
  const raw = process.env.PORT ?? '3100';
  const port = Number.parseInt(raw, 10);
  if (!Number.isFinite(port) || port <= 0) {
    throw new Error(`Invalid PORT: ${raw}`);
  }
  return port;
}

export function logsDirectory(appHome: string): string {
  return join(appHome, 'logs');
}

/** Cursor CLI binary for `agent acp` (D1). */
export function resolveAgentBin(): string {
  const fromEnv = process.env.AGENT_BIN?.trim();
  return fromEnv && fromEnv.length > 0 ? fromEnv : 'agent';
}