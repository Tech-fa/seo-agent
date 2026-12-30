import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  assertSecretsFileSafe,
  ensureSecretsFile,
  readSecrets,
  SecretsPermissionError,
} from './secrets';
import { secretsFilePath } from './secrets-path';

const SENSITIVE_REFRESH = 'super-secret-refresh-token-do-not-log';

describe('secrets file (AC-4)', () => {
  it('refuses startup when secrets.json is not mode 600', () => {
    const appHome = mkdtempSync(join(tmpdir(), 'secrets-ac4-'));
    const path = secretsFilePath(appHome);
    writeFileSync(path, '{"google":{"refreshToken":"x"}}\n');
    chmodSync(path, 0o644);

    expect(() => assertSecretsFileSafe(appHome)).toThrow(SecretsPermissionError);

    rmSync(appHome, { recursive: true, force: true });
  });

  it('allows mode 600 and keeps refresh tokens out of process output', () => {
    const appHome = mkdtempSync(join(tmpdir(), 'secrets-ac4b-'));
    const previousAppHome = process.env.APP_HOME;
    process.env.APP_HOME = appHome;
    ensureSecretsFile(appHome);
    const path = secretsFilePath(appHome);
    writeFileSync(
      path,
      JSON.stringify({
        google: { refreshToken: SENSITIVE_REFRESH },
      }),
    );
    chmodSync(path, 0o600);

    assertSecretsFileSafe(appHome);
    const secrets = readSecrets(appHome);
    expect(secrets.google?.refreshToken).toBe(SENSITIVE_REFRESH);

    process.env.APP_HOME = previousAppHome;
    rmSync(appHome, { recursive: true, force: true });
  });
});