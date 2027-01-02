import { redactValue, summarizeToolResult } from './redactor';

describe('redactor (AC-4)', () => {
  it('redacts sensitive keys and URL userinfo', () => {
    const redacted = redactValue({
      token: 'abc',
      note: 'see https://u:p@host/x',
    }) as Record<string, unknown>;

    expect(redacted.token).toBe('***');
    expect(redacted.note).toBe('see https://***@host/x');
    expect(JSON.stringify(redacted)).not.toContain('abc');
    expect(JSON.stringify(redacted)).not.toContain('u:p');
  });

  it.each([
    ['Authorization: Bearer abcdefghijklmnop1234', 'Authorization: Bearer ***'],
    ['client_secret=abc&grant_type=x', 'client_secret=***&grant_type=x'],
    ['{"refresh_token": "abc", "a": 1}', '{"refresh_token": "***", "a": 1}'],
    [JSON.stringify('{"access_token":"abc"}'), JSON.stringify('{"access_token":"***"}')],
    ['got ya29.a0Af_x-y', 'got ***'],
    ['got 1//0abcdefghijklmnopqrstuvwx', 'got ***'],
    ['got eyJhbGci.eyJzdWIi.c2ln', 'got ***'],
  ])('redacts the secret in %s', (text, expected) => {
    expect(summarizeToolResult(text)).toBe(expected);
  });

  it('leaves text about tokens alone', () => {
    const text = 'Invalid token: expired. See https://example.com/page?key=roof';
    expect(summarizeToolResult(text)).toBe(text);
  });

  it('caps summaries at 2000 characters', () => {
    const summary = summarizeToolResult({ data: 'x'.repeat(5000) });
    expect(summary.length).toBeLessThanOrEqual(2000);
  });
});