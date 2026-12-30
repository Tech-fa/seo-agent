import type { PackSeedView } from '../../core/sdk';
import { SEO_AI_VISITS_COLLECTION } from './analytics/ai-visits';
import { SEO_AI_CRAWLERS_COLLECTION, type AiCrawlerUse } from './crawl/ai-crawlers';

const VISITS = [
  { op: 'sum', field: 'sessions', as: 'sessions' },
  { op: 'sum', field: 'keyEvents', as: 'keyEvents' },
];

const crawlerTable = (title: string, use: AiCrawlerUse): Record<string, unknown> => ({
  type: 'table',
  title,
  query: {
    collection: SEO_AI_CRAWLERS_COLLECTION,
    filter: [{ path: 'use', op: 'eq', value: use }],
    sort: [{ path: 'provider' }, { path: 'crawler' }],
  },
  options: {
    columns: ['provider', 'crawler', 'access', 'blockedPages', 'checkedPages', 'rules', 'note'],
  },
});

const visitsTable = (title: string, groupBy: 'page' | 'assistant'): Record<string, unknown> => ({
  type: 'table',
  title,
  query: {
    collection: SEO_AI_VISITS_COLLECTION,
    groupBy,
    metrics: VISITS,
    sort: [{ path: 'sessions', direction: 'desc' }, { path: groupBy }],
    limit: 100,
  },
});

const markdown = (content: string): Record<string, unknown> => ({
  type: 'markdown',
  options: { content },
});

export const aiVisibilitySeedView: PackSeedView = {
  slug: 'ai-visibility',
  title: 'AI assistants',
  seedVersion: 1,
  body: {
    widgets: [
      markdown(
        [
          '### Can AI services read the site?',
          '',
          'What `robots.txt` said at the last crawl, for the pages that crawl knew. A firewall or host can still block a crawler that `robots.txt` allows.',
          '',
          'Googlebot and Bingbot are not listed, because they are ordinary search crawlers.',
        ].join('\n'),
      ),
      crawlerTable('AI search and answer crawlers', 'Search and answers'),
      crawlerTable('AI model training crawlers', 'Model training'),
      markdown(
        [
          '### Do AI assistants send visitors?',
          '',
          '**These numbers are too low.** Many visits from AI assistants arrive without a source, for example from an app or a copied link, and Google Analytics counts them as direct. Visits from the AI answers in Google Search count as Google visits.',
          '',
          'Sessions and key events of the last 28 days with data, from the linked Google Analytics property.',
        ].join('\n'),
      ),
      visitsTable('Visits by AI assistant', 'assistant'),
      visitsTable('Visits from AI assistants by landing page', 'page'),
    ],
  },
};
