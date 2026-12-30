import type { PackSeedView } from '../../core/sdk';
import {
  SEO_AI_VISIT_PAGES_COLLECTION,
  SEO_AI_VISIT_SOURCES_COLLECTION,
} from './analytics/ai-visits';
import { SEO_AI_CRAWLERS_COLLECTION, type AiCrawlerUse } from './crawl/ai-crawlers';

const crawlerTable = (title: string, use: AiCrawlerUse): Record<string, unknown> => ({
  type: 'table',
  title,
  query: {
    collection: SEO_AI_CRAWLERS_COLLECTION,
    filter: [{ path: 'use', op: 'eq', value: use }],
    sort: [{ path: 'provider' }, { path: 'crawler' }],
  },
  options: {
    columns: ['provider', 'crawler', 'access', 'blocked', 'rules', 'note', 'checked'],
  },
});

const visitsTable = (
  title: string,
  collection: string,
  columns: string[],
): Record<string, unknown> => ({
  type: 'table',
  title,
  query: { collection, sort: [{ path: 'sessions', direction: 'desc' }, { path: columns[0] }] },
  options: { columns },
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
          'The column "rules" says which rules in `robots.txt` decide. A crawler without its own rules follows those for all crawlers.',
          '',
          'Googlebot and Bingbot are not listed, because they are ordinary search crawlers. Google\'s AI answers in Search use what Googlebot may read.',
          '',
          'The tables are empty until the first technical crawl.',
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
          'Sessions and key events of 28 days, from the linked Google Analytics property. The numbers follow about three days later.',
          '',
          'An empty table does not always mean no visits. Without a linked property, or before the first daily pull, there is no data.',
        ].join('\n'),
      ),
      visitsTable('Visits by AI assistant', SEO_AI_VISIT_SOURCES_COLLECTION, [
        'assistant',
        'sessions',
        'keyEvents',
        'from',
        'through',
      ]),
      visitsTable('Landing pages with most visits from AI assistants', SEO_AI_VISIT_PAGES_COLLECTION, [
        'page',
        'sessions',
        'keyEvents',
        'assistants',
      ]),
    ],
  },
};
