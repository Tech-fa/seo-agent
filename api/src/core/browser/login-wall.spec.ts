import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { detectLoginWall } from './login-wall';

const FIXTURES = join(__dirname, '../../../test/fixtures/pages');

function load(name: string): string {
  return readFileSync(join(FIXTURES, name), 'utf8');
}

describe('login wall detection (AC-2)', () => {
  it('classifies the five fixture pages', () => {
    const cases: { file: string; url: string; kind: string }[] = [
      {
        file: 'google-sign-in.html',
        url: 'https://accounts.google.com/v3/signin/identifier',
        kind: 'login',
      },
      {
        file: 'google-2step.html',
        url: 'https://accounts.google.com/signin/v2/challenge/totp',
        kind: 'second_factor',
      },
      {
        file: 'password-form.html',
        url: 'https://app.example.com/login',
        kind: 'login',
      },
      { file: 'captcha.html', url: 'https://example.com/check', kind: 'captcha' },
      { file: 'normal.html', url: 'https://example.com/home', kind: 'none' },
    ];

    for (const c of cases) {
      const html = load(c.file);
      expect(detectLoginWall(c.url, html).kind).toBe(c.kind);
    }
  });
});