import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const API = join(__dirname, '..');
const ROOT = join(API, '..');
const ESLINT = join(API, 'node_modules', '.bin', 'eslint');
const FIXTURES = join(__dirname, 'fixtures', 'lint-boundary');

const PACK_FILE = join(API, 'src/agents/example/tools/example.ts');
const PACK_TEST = join(API, 'src/agents/example/tools/example.spec.ts');
const CORE_FILE = join(API, 'src/core/tasks/example.ts');

const SDK_ONLY = 'Packs may import from the platform only through api/src/core/sdk.';
const OTHER_PACK = 'Packs must not import from another pack.';
const CORE_TO_PACK = 'Core code must not import agent packs.';

/** Messages from a command that lints the fixture as if it were saved at `path`. */
function lintAs(command: string, args: string[], cwd: string, fixture: string, path: string): string[] {
  const { stdout, stderr } = spawnSync(
    command,
    [...args, '--stdin', '--stdin-filename', path, '--format', 'json'],
    { cwd, input: readFileSync(join(FIXTURES, fixture)), encoding: 'utf8' },
  );
  const report = stdout.split('\n').find((line) => line.startsWith('[{'));
  if (!report) throw new Error(`No ESLint report:\n${stdout}\n${stderr}`);
  const [result] = JSON.parse(report) as [{ messages: { message: string }[] }];
  return result.messages.map((m) => m.message);
}

/** Runs the lint script of `api` itself, so its folder and its options are part of the test. */
function npmRunLint(fixture: string, path: string): string[] {
  return lintAs('npm', ['run', 'lint', '--'], API, fixture, path);
}

describe('pack import boundary (NFR-EXT-01)', () => {
  jest.setTimeout(30_000);

  it('reports a pack that imports core internals', () => {
    expect(npmRunLint('bad-core-import.ts', PACK_FILE)).toEqual([SDK_ONLY]);
  });

  it('reports an inline type import of core internals', () => {
    expect(npmRunLint('bad-pack-type-import.ts', PACK_FILE)).toEqual([SDK_ONLY]);
  });

  it('reports a pack that imports another pack', () => {
    expect(npmRunLint('bad-pack-import.ts', PACK_FILE)).toEqual([OTHER_PACK]);
  });

  it('reports a pack that imports another pack through a sibling path', () => {
    expect(npmRunLint('bad-sibling-pack-import.ts', PACK_FILE)).toEqual([OTHER_PACK]);
  });

  it('reports core code that imports a pack', () => {
    expect(npmRunLint('bad-core-to-pack-import.ts', CORE_FILE)).toEqual([CORE_TO_PACK]);
  });

  it('allows a pack to import the SDK', () => {
    expect(npmRunLint('good-sdk-import.ts', PACK_FILE)).toEqual([]);
  });

  it('allows core code to import core/agents', () => {
    expect(npmRunLint('good-core-agents-import.ts', CORE_FILE)).toEqual([]);
  });

  it('allows a pack test to import core internals', () => {
    expect(npmRunLint('bad-core-import.ts', PACK_TEST)).toEqual([]);
  });

  it.each([ROOT, join(API, 'src', 'agents')])('gives the same result when ESLint starts in %s', (cwd) => {
    const args = ['--config', join(ROOT, 'eslint.config.mjs')];
    expect(lintAs(ESLINT, args, cwd, 'bad-core-import.ts', PACK_FILE)).toEqual([SDK_ONLY]);
  });
});
