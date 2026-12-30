import type { SeoFindingDocument } from './types';
import { makeFinding } from './findings';
import { isUrlAllowed, readRobotsFile, rulesFor } from './robots';

export const SEO_AI_CRAWLERS_COLLECTION = 'seo_ai_crawlers' as const;

/** Owners often want other rules for training than for search and answers. */
export type AiCrawlerUse = 'Search and answers' | 'Model training';

interface AiCrawler {
  /** The name to use in robots.txt. */
  crawler: string;
  provider: string;
  use: AiCrawlerUse;
  /** What the provider says that a yes or no does not show. */
  note?: string;
  /** Fetches a page because a person asked, and may do so whatever robots.txt says. */
  mayIgnoreRobots?: true;
  /** Whose rules it follows when robots.txt does not name it, before the rules for all. */
  fallback?: string;
}

const MAY_IGNORE = {
  note: 'Opens pages that a person asks about, and may ignore robots.txt.',
  mayIgnoreRobots: true,
} as const;

/** Names and uses from each provider's own documentation, read on 2026-12-30. */
export const AI_CRAWLERS: readonly AiCrawler[] = [
  // https://developers.openai.com/api/docs/bots
  { crawler: 'OAI-SearchBot', provider: 'OpenAI', use: 'Search and answers' },
  { crawler: 'ChatGPT-User', provider: 'OpenAI', use: 'Search and answers', ...MAY_IGNORE },
  { crawler: 'GPTBot', provider: 'OpenAI', use: 'Model training' },
  // https://support.claude.com/en/articles/8896518
  { crawler: 'Claude-SearchBot', provider: 'Anthropic', use: 'Search and answers' },
  {
    crawler: 'Claude-User',
    provider: 'Anthropic',
    use: 'Search and answers',
    note: 'Opens pages that a person asks about.',
  },
  { crawler: 'ClaudeBot', provider: 'Anthropic', use: 'Model training' },
  // https://docs.perplexity.ai/guides/bots
  { crawler: 'PerplexityBot', provider: 'Perplexity', use: 'Search and answers' },
  { crawler: 'Perplexity-User', provider: 'Perplexity', use: 'Search and answers', ...MAY_IGNORE },
  // https://developers.google.com/crawling/docs/crawlers-fetchers/google-user-triggered-fetchers
  { crawler: 'Google-Agent', provider: 'Google', use: 'Search and answers', ...MAY_IGNORE },
  // https://developers.google.com/crawling/docs/google-extended
  {
    crawler: 'Google-Extended',
    provider: 'Google',
    use: 'Model training',
    note: 'Also covers answers outside Google Search. Does not affect Google Search.',
  },
  // https://support.apple.com/en-us/119829
  {
    crawler: 'Applebot',
    provider: 'Apple',
    use: 'Search and answers',
    note: 'Its pages may also train models, unless Applebot-Extended is blocked.',
    fallback: 'Googlebot',
  },
  { crawler: 'Applebot-Extended', provider: 'Apple', use: 'Model training' },
  // https://developers.facebook.com/docs/sharing/webmasters/web-crawlers
  { crawler: 'meta-webindexer', provider: 'Meta', use: 'Search and answers' },
  { crawler: 'meta-externalfetcher', provider: 'Meta', use: 'Search and answers', ...MAY_IGNORE },
  {
    crawler: 'meta-externalagent',
    provider: 'Meta',
    use: 'Model training',
    note: 'Also indexes content.',
  },
  // https://developer.amazon.com/amazonbot
  { crawler: 'Amzn-SearchBot', provider: 'Amazon', use: 'Search and answers' },
  { crawler: 'Amzn-User', provider: 'Amazon', use: 'Search and answers', ...MAY_IGNORE },
  {
    crawler: 'Amazonbot',
    provider: 'Amazon',
    use: 'Model training',
    note: 'Also improves other Amazon products.',
  },
  // https://docs.mistral.ai/robots
  { crawler: 'MistralAI-Index', provider: 'Mistral', use: 'Search and answers' },
  {
    crawler: 'MistralAI-User',
    provider: 'Mistral',
    use: 'Search and answers',
    note: 'Opens pages that a person asks about.',
  },
  { crawler: 'MistralAI-Training', provider: 'Mistral', use: 'Model training' },
];

export interface AiCrawlerAccess {
  crawler: string;
  provider: string;
  use: AiCrawlerUse;
  /** Unknown when robots.txt could not be read. */
  access: 'Allowed' | 'Partly blocked' | 'Blocked' | 'Unknown';
  blockedPages: number;
  checkedPages: number;
  /** Which part of robots.txt decides. */
  rules: string;
  note: string;
  checkedAt: string;
}

export function checkAiCrawlers(params: {
  /** The answer to the request for robots.txt. */
  robots: { status: number; body: string };
  /** Every address of the site that is known, the home page included. */
  urls: string[];
  checkedAt: string;
}): AiCrawlerAccess[] {
  const { status, body } = params.robots;
  // Crawlers read "not found" as no rules, and a server error as "try later".
  const isReadable = status !== 429 && status < 500;
  const file = readRobotsFile(status === 200 ? body : '');
  const urls = params.urls.map((url) => new URL(url));

  return AI_CRAWLERS.map(({ crawler, provider, use, note = '', fallback }) => {
    const base = { crawler, provider, use, note, checkedAt: params.checkedAt };
    if (!isReadable) {
      return {
        ...base,
        access: 'Unknown',
        blockedPages: 0,
        checkedPages: 0,
        rules: `robots.txt answered with error ${status}`,
      };
    }
    const deciding = [crawler, ...(fallback ? [fallback] : []), '*'].find((name) =>
      rulesFor(file, name),
    );
    const rules = deciding ? rulesFor(file, deciding) : null;
    const blockedPages = rules ? urls.filter((url) => !isUrlAllowed(rules, url)).length : 0;
    return {
      ...base,
      access:
        blockedPages === 0
          ? 'Allowed'
          : blockedPages === urls.length
            ? 'Blocked'
            : 'Partly blocked',
      blockedPages,
      checkedPages: urls.length,
      rules:
        deciding === undefined
          ? 'Not listed'
          : deciding === '*'
            ? 'Not listed, follows the rules for all crawlers'
            : deciding === crawler
              ? 'Listed by name'
              : `Not listed, follows the rules for ${deciding}`,
    };
  });
}

/**
 * One finding for all search and answer crawlers that cannot read any page.
 * Blocking training is a choice, and some crawlers do not follow robots.txt.
 */
export function aiCrawlerFindings(params: {
  crawlId: string;
  origin: string;
  access: AiCrawlerAccess[];
  previous: SeoFindingDocument[];
}): SeoFindingDocument[] {
  const { crawlId, origin, access } = params;
  const finding = makeFinding({
    crawlId,
    category: 'robots',
    severity: 'low',
    url: `${origin}/robots.txt`,
    evidence: {},
    detail: 'ai-search-crawlers-blocked',
  });
  if (access.some((row) => row.access === 'Unknown')) {
    // Not known to be solved, so it stays as it was.
    return params.previous.filter(
      (prior) => prior.state === 'open' && prior.fingerprint === finding.fingerprint,
    );
  }
  const blocked = access.filter(
    (row) =>
      row.access === 'Blocked' &&
      row.use === 'Search and answers' &&
      !AI_CRAWLERS.some(({ crawler, mayIgnoreRobots }) => crawler === row.crawler && mayIgnoreRobots),
  );
  if (blocked.length === 0) {
    return [];
  }
  return [
    {
      ...finding,
      evidence: {
        blockedCrawlers: blocked.map(({ crawler, provider }) => `${crawler} (${provider})`),
        effect: 'These AI assistants cannot read the site for search and answers.',
        advice: 'Change robots.txt only if the owner did not mean to block them.',
      },
    },
  ];
}
