import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { secretsFilePath } from './secrets-path';

export interface GoogleSecrets {
  clientId?: string;
  clientSecret?: string;
  refreshToken?: string;
}

export interface AppSecretsFile {
  google?: GoogleSecrets;
  [key: string]: unknown;
}

export class SecretsPermissionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SecretsPermissionError';
  }
}

function isGroupOrWorldReadable(mode: number): boolean {
  return (mode & 0o077) !== 0;
}

export function assertSecretsFileSafe(appHome: string): void {
  const path = secretsFilePath(appHome);
  if (!existsSync(path)) {
    return;
  }
  const mode = statSync(path).mode;
  if (isGroupOrWorldReadable(mode)) {
    throw new SecretsPermissionError(
      `Secrets file ${path} must be readable only by you (chmod 600). Run: chmod 600 "${path}"`,
    );
  }
}

export function ensureSecretsFile(appHome: string): void {
  const path = secretsFilePath(appHome);
  if (existsSync(path)) {
    return;
  }
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, '{}\n', { mode: 0o600 });
}

export function readSecrets(appHome: string): AppSecretsFile {
  ensureSecretsFile(appHome);
  const path = secretsFilePath(appHome);
  const raw = readFileSync(path, 'utf8');
  try {
    return JSON.parse(raw) as AppSecretsFile;
  } catch {
    return {};
  }
}

export function writeSecrets(appHome: string, secrets: AppSecretsFile): void {
  const path = secretsFilePath(appHome);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, `${JSON.stringify(secrets, null, 2)}\n`, { mode: 0o600 });
  chmodSync(path, 0o600);
}

export function hasGoogleRefreshToken(appHome: string): boolean {
  const secrets = readSecrets(appHome);
  const token = secrets.google?.refreshToken;
  return typeof token === 'string' && token.length > 0;
}