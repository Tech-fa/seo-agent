import { ESLint } from 'eslint';
import { join } from 'node:path';

const FIXTURES = join(__dirname, 'fixtures', 'lint-boundary');

async function lintFile(name: string): Promise<ESLint.LintResult[]> {
  const eslint = new ESLint({
    cwd: join(__dirname, '..', '..'),
    overrideConfigFile: join(__dirname, '..', '..', 'eslint.config.mjs'),
  });
  return eslint.lintFiles([join(FIXTURES, name)]);
}

function errorCount(results: ESLint.LintResult[]): number {
  return results.reduce((n, r) => n + r.errorCount, 0);
}

describe('pack import boundary (NFR-EXT-01)', () => {
  it(
    'flags core internals and cross-pack imports; allows sdk',
    async () => {
    const badCore = await lintFile('bad-core-import.ts');
    const badPack = await lintFile('bad-pack-import.ts');
    const goodSdk = await lintFile('good-sdk-import.ts');

    expect(errorCount(badCore)).toBeGreaterThanOrEqual(1);
    expect(errorCount(badPack)).toBeGreaterThanOrEqual(1);
    expect(errorCount(goodSdk)).toBe(0);

    expect(errorCount(badCore) + errorCount(badPack)).toBeGreaterThanOrEqual(2);
    },
    30_000,
  );
});