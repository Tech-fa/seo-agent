import { matchSearchConsoleProperty } from './property-match';
import { siteUrlsFixture } from './fixtures/search-analytics';

describe('property-match (AC-1)', () => {
  it('prefers sc-domain over URL-prefix for www.example.com', () => {
    const property = matchSearchConsoleProperty(
      'https://www.example.com',
      siteUrlsFixture,
    );
    expect(property).toBe('sc-domain:example.com');
  });

  it('returns null when no property matches', () => {
    expect(
      matchSearchConsoleProperty('https://other.test', siteUrlsFixture),
    ).toBeNull();
  });
});