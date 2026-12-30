import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AcpClient } from './acp-client';

describe('AcpClient spawn failures', () => {
  let temp: string;

  beforeEach(() => {
    temp = mkdtempSync(join(tmpdir(), 'acp-client-'));
  });

  afterEach(() => {
    rmSync(temp, { recursive: true, force: true });
  });

  it('rejects open() instead of crashing when the workspace folder is gone', async () => {
    const client = new AcpClient({
      command: process.execPath,
      args: ['-e', ''],
      cwd: join(temp, 'deleted-workspace'),
    });

    await expect(client.open()).rejects.toThrow(/ACP process failed/);
    expect(client.state).toBe('closed');
    expect(client.isProcessAlive()).toBe(false);
  });

  it('rejects open() instead of crashing when the agent binary is missing', async () => {
    const client = new AcpClient({
      command: join(temp, 'no-such-agent'),
      args: ['acp'],
      cwd: temp,
    });

    await expect(client.open()).rejects.toThrow(/ENOENT/);
    expect(client.state).toBe('closed');
  });
});
