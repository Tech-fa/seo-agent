import type { PageFactsRow, SeoRankingRow } from '../types';

const BASE = '2026-12-01';

export const ctrGapSiteRows: SeoRankingRow[] = [
  {
    page: 'https://www.example.com/weak',
    query: 'main query',
    date: BASE,
    clicks: 20,
    impressions: 500,
    ctr: 0.04,
    position: 3,
  },
  {
    page: 'https://www.example.com/other-a',
    query: 'noise a',
    date: BASE,
    clicks: 90,
    impressions: 1000,
    ctr: 0.09,
    position: 2.5,
  },
  {
    page: 'https://www.example.com/other-b',
    query: 'noise b',
    date: BASE,
    clicks: 45,
    impressions: 500,
    ctr: 0.09,
    position: 3.1,
  },
];

export const ctrGapLowImpressionsRow: SeoRankingRow[] = [
  {
    page: 'https://www.example.com/weak',
    query: 'main query',
    date: BASE,
    clicks: 6,
    impressions: 150,
    ctr: 0.04,
    position: 3,
  },
  ...ctrGapSiteRows.filter((r) => r.page !== 'https://www.example.com/weak'),
];

export const importantUrlRankingRows: SeoRankingRow[] = [
  {
    page: 'https://www.example.com/b',
    query: 'q',
    date: BASE,
    clicks: 5,
    impressions: 100,
    ctr: 0.05,
    position: 5,
  },
  {
    page: 'https://www.example.com/a',
    query: 'q',
    date: BASE,
    clicks: 10,
    impressions: 50,
    ctr: 0.2,
    position: 3,
  },
  {
    page: 'https://www.example.com/c',
    query: 'q',
    date: BASE,
    clicks: 10,
    impressions: 200,
    ctr: 0.05,
    position: 8,
  },
];

export const linkCandidateRankings: SeoRankingRow[] = [
  {
    page: 'https://www.example.com/target',
    query: 'shared topic',
    date: BASE,
    clicks: 2,
    impressions: 100,
    ctr: 0.02,
    position: 12,
  },
  {
    page: 'https://www.example.com/strong',
    query: 'shared topic',
    date: BASE,
    clicks: 30,
    impressions: 400,
    ctr: 0.075,
    position: 4,
  },
  {
    page: 'https://www.example.com/mid',
    query: 'shared topic',
    date: BASE,
    clicks: 10,
    impressions: 200,
    ctr: 0.05,
    position: 6,
  },
  {
    page: 'https://www.example.com/linked',
    query: 'shared topic',
    date: BASE,
    clicks: 40,
    impressions: 500,
    ctr: 0.08,
    position: 3,
  },
  {
    page: 'https://www.example.com/unrelated',
    query: 'other',
    date: BASE,
    clicks: 50,
    impressions: 500,
    ctr: 0.1,
    position: 3,
  },
];

export const linkCandidatePages: PageFactsRow[] = [
  {
    finalUrl: 'https://www.example.com/target',
    title: 'Target',
    description: null,
    h1s: ['Target'],
    headings: ['Shared Heading'],
    internalLinks: [],
    jsonLd: [],
  },
  {
    finalUrl: 'https://www.example.com/strong',
    title: 'Strong',
    description: null,
    h1s: ['Strong'],
    headings: ['Shared Heading', 'Extra'],
    internalLinks: [{ href: '/else', anchor: 'else' }],
    jsonLd: [],
  },
  {
    finalUrl: 'https://www.example.com/mid',
    title: 'Mid',
    description: null,
    h1s: ['Mid'],
    headings: ['Shared Heading'],
    internalLinks: [],
    jsonLd: [],
  },
  {
    finalUrl: 'https://www.example.com/linked',
    title: 'Linked',
    description: null,
    h1s: ['Linked'],
    headings: ['Shared Heading'],
    internalLinks: [{ href: '/target', anchor: 'target page' }],
    jsonLd: [],
  },
  {
    finalUrl: 'https://www.example.com/unrelated',
    title: 'Unrelated',
    description: null,
    h1s: ['Unrelated'],
    headings: ['Different'],
    internalLinks: [],
    jsonLd: [],
  },
];

function dayRows(
  urlA: string,
  urlB: string,
  query: string,
  days: string[],
  winnerPattern: ('a' | 'b')[],
): SeoRankingRow[] {
  const rows: SeoRankingRow[] = [];
  for (let i = 0; i < days.length; i += 1) {
    const winner = winnerPattern[i];
    const date = days[i]!;
    rows.push({
      page: urlA,
      query,
      date,
      clicks: 5,
      impressions: 60,
      ctr: 0.08,
      position: winner === 'a' ? 2 : 8,
    });
    rows.push({
      page: urlB,
      query,
      date,
      clicks: 4,
      impressions: 60,
      ctr: 0.07,
      position: winner === 'b' ? 2 : 8,
    });
  }
  return rows;
}

const CANNIBAL_DAYS_SIX = [
  '2026-11-24',
  '2026-11-25',
  '2026-11-26',
  '2026-11-27',
  '2026-11-28',
  '2026-11-29',
  '2026-11-30',
  '2026-12-01',
];

export const cannibalSixAlternations = dayRows(
  'https://www.example.com/a',
  'https://www.example.com/b',
  'compete query',
  CANNIBAL_DAYS_SIX,
  ['a', 'b', 'a', 'b', 'a', 'b', 'a', 'b'],
);

export const cannibalThreeAlternations = dayRows(
  'https://www.example.com/a',
  'https://www.example.com/b',
  'compete query',
  CANNIBAL_DAYS_SIX.slice(0, 4),
  ['a', 'b', 'a', 'b'],
);