/**
 * Manual spike: talk to the real `agent acp` on a scratch repo.
 * Usage: npx ts-node api/scripts/acp-spike.ts [workspaceDir]
 */
import { spawn } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveAgentBin } from '../src/config/app.config';
import { ACP_PROTOCOL_VERSION } from '../src/core/agent-session/acp.types';

function ensureScratchRepo(dir: string): void {
  if (!existsSync(join(dir, '.git'))) {
    execFileSync('git', ['init'], { cwd: dir });
    execFileSync('git', ['config', 'user.email', 'spike@example.com'], {
      cwd: dir,
    });
    execFileSync('git', ['config', 'user.name', 'Spike'], { cwd: dir });
    writeFileSync(join(dir, 'README.md'), '# spike\n');
    execFileSync('git', ['add', 'README.md'], { cwd: dir });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: dir });
  }
}

async function main(): Promise<void> {
  const cwd =
    process.argv[2]?.trim() ||
    mkdtempSync(join(tmpdir(), 'acp-spike-'));
  mkdirSync(cwd, { recursive: true });
  ensureScratchRepo(cwd);

  const child = spawn(resolveAgentBin(), ['acp'], {
    cwd,
    stdio: ['pipe', 'pipe', 'inherit'],
  });

  let buf = '';
  let nextId = 0;
  let protocolVersion: number | null = null;
  let sessionId: string | null = null;
  let updates = 0;
  let permissionSample: unknown = null;

  const send = (method: string, params?: unknown) => {
    const id = ++nextId;
    child.stdin.write(
      `${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`,
    );
    return id;
  };

  const done = new Promise<void>((resolve, reject) => {
    child.stdout.on('data', (chunk: Buffer) => {
      buf += chunk.toString();
      let idx: number;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line) continue;
        const msg = JSON.parse(line) as Record<string, unknown>;
        if (msg.method === 'session/update') {
          updates += 1;
        }
        if (msg.method === 'session/request_permission') {
          permissionSample = msg.params;
          child.stdin.write(
            `${JSON.stringify({
              jsonrpc: '2.0',
              id: msg.id,
              result: { selectedOptionId: 'reject-once' },
            })}\n`,
          );
        }
        if (msg.id === 1 && msg.result) {
          protocolVersion = (msg.result as { protocolVersion: number })
            .protocolVersion;
          send('session/new', { cwd, mcpServers: [] });
        }
        if (msg.id === 2 && msg.result) {
          sessionId = (msg.result as { sessionId: string }).sessionId;
          send('session/prompt', {
            sessionId,
            prompt: [{ type: 'text', text: 'Reply with only OK' }],
          });
        }
        if (msg.id === 3 && msg.result) {
          console.log(
            JSON.stringify(
              {
                ok: true,
                protocolVersion,
                negotiatedProtocolVersion: ACP_PROTOCOL_VERSION,
                sessionId,
                stopReason: (msg.result as { stopReason: string }).stopReason,
                updateCount: updates,
                mcpServersRequired: true,
                permissionSample,
              },
              null,
              2,
            ),
          );
          child.kill();
          resolve();
        }
        if (msg.error) {
          reject(new Error(String((msg.error as { message: string }).message)));
        }
      }
    });
    child.on('exit', (code) => {
      if (code && code !== 0) {
        reject(new Error(`agent acp exited with code ${code}`));
      }
    });
  });

  send('initialize', {
    protocolVersion: ACP_PROTOCOL_VERSION,
    clientInfo: { name: 'acp-spike', version: '0' },
  });

  await done;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});