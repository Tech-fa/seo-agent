import { foldText } from './topic';

const DIGITS = /\d+(?:[.,]\d+)*/g;

const NUMBER_WORDS: Record<string, string> = {
  two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8',
  nine: '9', ten: '10', eleven: '11', twelve: '12', fifteen: '15', twenty: '20',
  thirty: '30', forty: '40', fifty: '50', sixty: '60', seventy: '70',
  eighty: '80', ninety: '90', dozen: 'dozens', dozens: 'dozens',
  hundred: 'hundreds', hundreds: 'hundreds', thousand: 'thousands',
  thousands: 'thousands', million: 'millions', millions: 'millions',
};
const NUMBER_WORD = new RegExp(`\\b(?:${Object.keys(NUMBER_WORDS).join('|')})\\b`, 'g');
const QUOTED = /[“"«]([^”"»]{12,1000})[”"»]|‘([^’]{12,1000})’(?!\p{L})/gu;
const NEGATION = /\b(?:not|never|no|none|without|cannot|nobody|nothing)\b|n't\b/;

/** 1,200 and 1 200 become 1200; 1.5 stays apart from 15 and from 5. */
function joinThousands(text: string): string {
  return text
    .replace(/(?<![\d.,])\d{1,3}(?:[,.\s]\d{3})+(?![\d]|[.,]\d)/g, (n) =>
      n.replace(/\D/g, ''),
    );
}

/** Words and numbers only, so punctuation and case do not matter. */
export function plain(text: string): string {
  return joinThousands(foldText(text))
    .replace(/%/g, ' percent ')
    .replace(/(?<=\d)[.,](?=\d)/g, '_')
    .replace(/[^\p{L}\p{N}_]+/gu, ' ')
    .trim();
}

/** Whole words only. Both sides are the output of `plain`. */
export function plainContains(haystack: string, needle: string): boolean {
  return needle !== '' && ` ${haystack} `.includes(` ${needle} `);
}

export function contains(haystack: string, needle: string): boolean {
  return plainContains(plain(haystack), plain(needle));
}

/** Numbers in figures or words, written one way. */
export function numbersIn(text: string): string[] {
  const folded = foldText(text);
  return [
    ...(joinThousands(folded).match(DIGITS) ?? []).map((n) => n.replace(',', '.')),
    ...(folded.match(NUMBER_WORD) ?? []).map((word) => NUMBER_WORDS[word]!),
  ];
}

export function quotesIn(text: string): string[] {
  return [...text.matchAll(QUOTED)].map((match) => match[1] ?? match[2] ?? '');
}

export function isNegated(text: string): boolean {
  return NEGATION.test(foldText(text));
}

export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=[\p{Lu}\p{N}"“‘«$€£])/u)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

/** The source says it word for word, and not as part of "we never …". */
export function saysVerbatim(source: string, claim: string): boolean {
  if (!contains(source, claim)) {
    return false;
  }
  const sentence = splitSentences(source).find((row) => contains(row, claim));
  return !sentence || isNegated(sentence) === isNegated(claim);
}
