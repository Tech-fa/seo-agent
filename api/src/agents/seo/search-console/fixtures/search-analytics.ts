import type { SearchAnalyticsRow } from '../types';

/** First page of a paginated Search Console pull fixture. */
export const analyticsPageOne: SearchAnalyticsRow[] = [
  {
    keys: ['https://www.example.com/', 'brand query', '2026-12-01'],
    clicks: 10,
    impressions: 100,
    ctr: 0.1,
    position: 5.2,
  },
  {
    keys: ['https://www.example.com/about', 'about us', '2026-12-01'],
    clicks: 2,
    impressions: 40,
    ctr: 0.05,
    position: 8.1,
  },
];

/** Second page returns one revised row for 2026-12-01 and a new day. */
export const analyticsPageTwo: SearchAnalyticsRow[] = [
  {
    keys: ['https://www.example.com/', 'brand query', '2026-12-01'],
    clicks: 12,
    impressions: 110,
    ctr: 0.109,
    position: 4.9,
  },
  {
    keys: ['https://www.example.com/', 'brand query', '2026-12-02'],
    clicks: 8,
    impressions: 90,
    ctr: 0.089,
    position: 5.5,
  },
];

export const siteUrlsFixture = [
  'sc-domain:example.com',
  'https://www.example.com/',
];