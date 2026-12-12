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

  it('caps summaries at 2000 characters', () => {
    const summary = summarizeToolResult({ data: 'x'.repeat(5000) });
    expect(summary.length).toBeLessThanOrEqual(2000);
  });
});