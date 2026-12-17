import { shouldSubmitSitemap } from './sitemap-staleness';

describe('sitemap staleness (AC-3)', () => {
  const now = new Date('2026-12-16T12:00:00.000Z');
  const hashA = 'hash-a';
  const hashB = 'hash-b';
  const readEightDaysAgo = '2026-12-08T12:00:00.000Z';

  it('submits changed, unchanged clean, and error-stale sitemaps (3 of 3)', () => {
    expect(
      shouldSubmitSitemap({
        contentHash: hashB,
        lastSubmittedHash: hashA,
        lastReadHasErrors: false,
        now,
      }),
    ).toBe(true);

    expect(
      shouldSubmitSitemap({
        contentHash: hashA,
        lastSubmittedHash: hashA,
        lastReadHasErrors: false,
        lastReadAt: readEightDaysAgo,
        now,
      }),
    ).toBe(false);

    expect(
      shouldSubmitSitemap({
        contentHash: hashA,
        lastSubmittedHash: hashA,
        lastReadHasErrors: true,
        lastReadAt: readEightDaysAgo,
        now,
      }),
    ).toBe(true);
  });
});