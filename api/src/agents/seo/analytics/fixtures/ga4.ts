import type { AccountSummaryInput } from '../property-match';

export const accountSummariesFixture: AccountSummaryInput[] = [
  {
    account: 'Other',
    displayName: 'Other',
    property: 'properties/111',
    propertyDisplayName: 'Other site',
    webStreamDefaultUri: 'https://other.example',
  },
  {
    account: 'Main',
    displayName: 'Main',
    property: 'properties/222',
    propertyDisplayName: 'Example site',
    webStreamDefaultUri: 'https://example.com',
  },
];

export const ga4OrganicRows = [
  {
    date: '2026-12-01',
    landingPagePlusQueryString: '/blog/post?utm=1',
    sessions: 10,
    engagedSessions: 8,
    keyEvents: 2,
  },
  {
    date: '2026-12-01',
    landingPagePlusQueryString: '/',
    sessions: 5,
    engagedSessions: 4,
    keyEvents: 1,
  },
];

export const ga4TotalRows = [
  {
    date: '2026-12-01',
    landingPagePlusQueryString: '/blog/post',
    sessions: 20,
    engagedSessions: 15,
    keyEvents: 4,
  },
  {
    date: '2026-12-01',
    landingPagePlusQueryString: '/',
    sessions: 12,
    engagedSessions: 9,
    keyEvents: 3,
  },
];