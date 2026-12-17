import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import seoPack from './index';

function isBlocked(url: string, patterns: string[]): boolean {
  return patterns.some((pattern) => {
    if (pattern.endsWith('*')) {
      return url.startsWith(pattern.slice(0, -1));
    }
    return url === pattern;
  });
}

function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...listSourceFiles(full));
    } else if (/\.(ts|js)$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

describe('seo safety (AC-3)', () => {
  it('blocks Google search result URLs for the seo pack', () => {
    const patterns = seoPack.manifest.blockedUrlPatterns ?? [];
    expect(
      isBlocked('https://www.google.com/search?q=test', patterns),
    ).toBe(true);
    expect(isBlocked('https://example.com/', patterns)).toBe(false);
  });

  it('does not reference Indexing API or disavow endpoints in pack sources', () => {
    const root = join(__dirname);
    const files = listSourceFiles(root);
    const banned = [
      /indexing\.googleapis\.com/i,
      /searchconsole\.googleapis\.com\/.*disavow/i,
      /\.disavow\s*\(/i,
    ];
    for (const file of files) {
      if (file.endsWith('.spec.ts')) {
        continue;
      }
      const text = readFileSync(file, 'utf8');
      for (const pattern of banned) {
        expect(text).not.toMatch(pattern);
      }
    }
  });
});