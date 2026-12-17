import type { PageFactsRow } from '../../onpage/types';
import type { RankingInputRow } from '../types';

const today = new Date().toISOString().slice(0, 10);

export const gapRankingRows: RankingInputRow[] = [
  {
    query: 'widget sizing guide',
    page: '/guides/widget-size',
    date: today,
    impressions: 150,
    position: 18,
  },
  {
    query: 'widget size chart',
    page: '/guides/widget-size',
    date: today,
    impressions: 150,
    position: 18,
  },
  {
    query: 'premium widget review',
    page: '/reviews/premium-widget',
    date: today,
    impressions: 200,
    position: 4,
  },
  {
    query: 'best premium widget',
    page: '/reviews/premium-widget',
    date: today,
    impressions: 150,
    position: 4,
  },
];

export const gapPageFacts: PageFactsRow[] = [
  {
    finalUrl: 'https://www.example.com/guides/widget-size',
    title: 'Misc guides',
    h1s: ['Guides'],
    headings: ['Guides', 'Other topics'],
  } as PageFactsRow,
  {
    finalUrl: 'https://www.example.com/reviews/premium-widget',
    title: 'Best premium widget review',
    h1s: ['Best premium widget review'],
    headings: ['Best premium widget review', 'Why premium widget wins'],
  } as PageFactsRow,
];