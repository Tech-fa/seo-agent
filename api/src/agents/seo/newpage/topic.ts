import { STOP_WORDS } from './tokens';

/** Words that describe the search, not the subject, so proof need not mention them. */
const GENERIC_WORDS = new Set([
  'affordable',
  'best',
  'buy',
  'chart',
  'cheap',
  'company',
  'cost',
  'example',
  'guide',
  'hire',
  'idea',
  'near',
  'nearby',
  'price',
  'pricing',
  'service',
  'tip',
  'top',
  'des',
  'les',
  'pour',
  'prix',
]);

const SHORT_STOP_WORDS = new Set(
  'am do go he if me my no so up us we au ce de du en et il la le ne on ou sa se si un'.split(' '),
);

export function foldText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function singular(token: string): string {
  if (token.endsWith('ies') && token.length > 4) {
    return `${token.slice(0, -3)}y`;
  }
  return token.length > 3 && token.endsWith('s') && !token.endsWith('ss')
    ? token.slice(0, -1)
    : token;
}

/**
 * A rough stem, so "plumber", "plumbing" and "plumb", "tile" and "tiling", or
 * "renovated" and "renovation" count as one word. Only compared with other stems.
 */
function stem(token: string): string {
  const word = singular(token);
  if (/\d/.test(word)) {
    return word;
  }
  let root = word
    .replace(/(?:ing|ion|er|ed)$/, '')
    .replace(/(?<=.{5})at$/, '');
  if (root.length < 3 || !/[aeiouy]/.test(root)) {
    root = word;
  } else if (root !== word && /^[^aeiou][aeiou][^aeiouwxy]$/.test(root)) {
    // "tiling" comes from "tile", not from "til".
    root = `${root}e`;
  } else if (root !== word && root.length === 3) {
    // Too short to tell "tower" from "towing".
    root = word;
  }
  return root
    .replace(/(?<=.{4})e$/, '')
    .replace(/([^aeiou])\1$/, '$1');
}

/** Two-letter words count ("AC", "TV", "EV") unless they only join others. */
function contentWords(text: string): string[] {
  return foldText(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t) && !SHORT_STOP_WORDS.has(t));
}

export function contentTokens(text: string): string[] {
  return contentWords(text).map(stem);
}

/**
 * The words that name a topic: those in more than half of its queries, without
 * generic search words. Falls back to the most frequent words.
 */
export function topicCoreTokens(queries: string[]): string[] {
  const frequency = new Map<string, number>();
  const generic = new Set<string>();
  for (const query of queries) {
    const words = contentWords(query);
    for (const token of new Set(words.map(stem))) {
      frequency.set(token, (frequency.get(token) ?? 0) + 1);
    }
    words
      .filter((word) => GENERIC_WORDS.has(singular(word)))
      .forEach((word) => generic.add(stem(word)));
  }
  const all = [...frequency.entries()];
  const specific = all.filter(([token]) => !generic.has(token));
  const pool = specific.length > 0 ? specific : all;
  const majority = pool.filter(([, count]) => count > queries.length / 2);
  const highest = Math.max(0, ...pool.map(([, count]) => count));
  const chosen =
    majority.length > 0
      ? majority
      : pool.filter(([, count]) => count === highest);
  return chosen.map(([token]) => token).sort();
}

/** Stable key, so a query added to a cluster does not make it a new topic. */
export function topicKey(queries: string[]): string {
  const core = topicCoreTokens(queries);
  return core.length > 0
    ? core.join('+')
    : queries.map(foldText).sort().join('|');
}

/** Two clusters are one topic when their key matches or they share a query. */
export function isSameTopic(
  a: { topicKey: string; queries: string[] },
  b: { topicKey: string; queries: string[] },
): boolean {
  const known = new Set(a.queries.map(foldText));
  return (
    a.topicKey === b.topicKey || b.queries.some((query) => known.has(foldText(query)))
  );
}

export function mentionsAll(text: string, tokens: string[]): boolean {
  const present = new Set(contentTokens(text));
  return tokens.every((token) => present.has(token));
}

export function mentionsAny(text: string, tokens: string[]): boolean {
  const present = new Set(contentTokens(text));
  return tokens.some((token) => present.has(token));
}
