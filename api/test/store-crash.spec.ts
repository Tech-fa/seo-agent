import { fork, type ChildProcess } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SqliteStore } from '../src/core/store/sqlite-store';

const WORKER = join(__dirname, 'fixtures', 'store-crash-worker.ts');
const TS_NODE_REGISTER = require.resolve('ts-node/register');

function readCommittedIds(progressPath: string): number[] {
  if (!existsSync(progressPath)) {
    return [];
  }
  return readFileSync(progressPath, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => Number.parseInt(line, 10))
    .filter((n) => Number.isFinite(n));
}

function killChild(child: ChildProcess): Promise<void> {
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', () => resolve());
    child.kill('SIGKILL');
  });
}

describe('store crash durability (NFR-REL-01)', () => {
  jest.setTimeout(120_000);

  it('AC-3: preserves committed writes after SIGKILL during 1,000 writes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'store-crash-'));
    const dbPath = join(dir, 'store.sqlite');
    const progressPath = join(dir, 'committed.txt');
    writeFileSync(progressPath, '');

    const child = fork(WORKER, [dbPath, progressPath], {
      execArgv: ['-r', TS_NODE_REGISTER],
      silent: true,
    });

    const started = Date.now();
    while (readCommittedIds(progressPath).length < 5 && Date.now() - started < 15_000) {
      await new Promise((r) => setTimeout(r, 50));
    }

    await killChild(child);

    const committed = readCommittedIds(progressPath);
    expect(committed.length).toBeGreaterThan(0);

    const store = new SqliteStore(dbPath);
    expect(store.integrityCheck()).toBe('ok');

    for (const index of committed) {
      const id = `doc-${index}`;
      const doc = store.get('crash_docs', id);
      expect(doc).not.toBeNull();
      expect(doc?.index).toBe(index);
    }

    store.close();
    rmSync(dir, { recursive: true, force: true });
    if (existsSync(progressPath)) {
      unlinkSync(progressPath);
    }
  });
});