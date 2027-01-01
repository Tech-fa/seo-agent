import { createHash } from 'node:crypto';
import { foldText, mentionsAll, mentionsAny, topicCoreTokens } from './topic';
import { countWords } from './tokens';
import { readPageBlocks } from './page-blocks';
import { isNegated, plain, plainContains, quotesIn, splitSentences } from './text-match';

export const SEO_NEWPAGE_PROOF_COLLECTION = 'seo_newpage_proof' as const;
export const SEO_NEWPAGE_ANSWERS_COLLECTION = 'seo_newpage_answers' as const;

/** A page needs this many separate pieces of proof, one of them first-hand. */
export const MIN_PROOF_ITEMS = 2;
export const MAX_PROOF_ITEMS = 60;
const MAX_PROOF_TEXT = 6000;
const MIN_STATEMENT_WORDS = 4;

export type ProofKind =
  | 'owner_answer'
  | 'project'
  | 'photo'
  | 'testimonial'
  | 'price'
  | 'faq'
  | 'fact';

/**
 * General facts and FAQs can be written by anyone; these need real work behind
 * them. A photo supports a page but is not enough: only its alt text can be read.
 */
const FIRST_HAND_KINDS = new Set<ProofKind>([
  'owner_answer',
  'project',
  'testimonial',
  'price',
]);

export interface ProofItem {
  /** Made from the content, so it never points at another item in a later check. */
  id: string;
  kind: ProofKind;
  text: string;
  /** Page path on the site, or the question the owner answered. */
  from: string;
}

export interface ProofSnapshot {
  topicKey: string;
  queries: string[];
  items: ProofItem[];
  enough: boolean;
}

export interface SitePageSource {
  path: string;
  source: string;
}

export interface OwnerAnswer {
  question: string;
  answer: string;
}

const PRICE = /[$€£]\s?\d|\d\s?(?:[$€£]|(?:usd|cad|eur|gbp|dollars?|euros?)\b)/i;
const PROJECT_PATH = /\/(projects?|portfolio|case-stud(?:y|ies)|our-work)\/[^/]+/i;

const DECORATIVE_IMAGE = /\b(icons?|logos?|placeholder|stock photo)\b|\.svg(?:$|\?)/i;
/** "Read our reviews" and "Start your project today" sit in proof sections but prove nothing. */
const CALL_TO_ACTION =
  /^(?:book|browse|call|check|contact|discover|explore|find|get|leave|learn|read|request|schedule|see|start|view|visit)\b.*\b(?:all|more|now|our|today|us|your)\b/i;
const MARKET_WORDS =
  /\b(?:average|generally|homeowners|industry|most|national|nationwide|typical|typically|usually)\b/i;
const OWN_WORDS = /\b(?:i|my|our|us|we)\b/i;

/** What others charge on average is a fact about the market, not the owner's price. */
function isMarketInformation(text: string): boolean {
  return MARKET_WORDS.test(text) && !OWN_WORDS.test(text);
}

/** Other ways to say no, for answers only. */
const NO_ANSWER = /\b(?:aucune?|dont|havent|jamais|pas|rien|unknown|unsure|zero)\b/;
/** "… without a complaint" says how the work went; it does not deny the work. */
const GOOD_OUTCOME = /,?\s(?:without|with (?:no|zero))\b/i;
/** ", no complaints" may also deny what comes before it, so a figure must come first. */
const GOOD_OUTCOME_AFTER_FIGURE = /(?<=[1-9].*),\s(?:no|not|never|none|nobody|nothing|zero)\b/i;
/** Shorter quotes may only repeat the topic of the question. */
const MIN_QUOTE_WORDS = 6;

function isDenial(text: string): boolean {
  return isNegated(text) || NO_ANSWER.test(foldText(text));
}

function isStatement(text: string): boolean {
  return countWords(text) >= MIN_STATEMENT_WORDS && !isDenial(text);
}

/** "No" and "we have never done this" are answers, but they prove nothing. */
export function isUsefulAnswer(answer: string): boolean {
  // A customer may well say "I would not hire anyone else".
  if (quotesIn(answer).some((quote) => countWords(quote) >= MIN_QUOTE_WORDS)) {
    return true;
  }
  return splitSentences(answer).some(
    (sentence) =>
      isPrice(sentence) ||
      isStatement(sentence) ||
      (/[1-9]/.test(sentence) && !isDenial(sentence)) ||
      isStatement(sentence.split(GOOD_OUTCOME)[0]!) ||
      isStatement(sentence.split(GOOD_OUTCOME_AFTER_FIGURE)[0]!),
  );
}

function proofId(item: Candidate): string {
  const content = [item.kind, item.from, item.text].join('\n');
  return `p${createHash('sha256').update(content).digest('hex').slice(0, 6)}`;
}

export function isPrice(text: string): boolean {
  return PRICE.test(text);
}

type Candidate = Omit<ProofItem, 'id'>;

function pageCandidates(page: SitePageSource, core: string[]): Candidate[] {
  const parsed = readPageBlocks(page.source);
  const pageContext = `${parsed.title} ${parsed.h1} ${page.path}`;
  const isProjectPage = PROJECT_PATH.test(page.path);
  const out: Candidate[] = [];

  /** The item itself must touch the topic; its page may supply the other words. */
  const add = (kind: ProofKind, text: string, heading: string): void => {
    const own = `${text} ${heading}`;
    if (mentionsAny(own, core) && mentionsAll(`${own} ${pageContext}`, core)) {
      out.push({ kind, text: text.slice(0, MAX_PROOF_TEXT), from: page.path });
    }
  };

  let projectPageUsed = false;
  for (const block of parsed.blocks) {
    if (block.role === 'heading') {
      continue;
    }
    if (isPrice(block.text) && block.role !== 'testimonial') {
      const text = block.heading ? `${block.heading}: ${block.text}` : block.text;
      add(isMarketInformation(text) ? 'fact' : 'price', text, block.heading);
      continue;
    }
    if (countWords(block.text) < MIN_STATEMENT_WORDS) {
      continue;
    }
    if (block.role === 'faq') {
      add('faq', `${block.heading} ${block.text}`, '');
    } else if (block.role !== 'text') {
      if (CALL_TO_ACTION.test(block.text)) {
        continue;
      }
      add(block.role, block.text, block.heading);
    } else if (isProjectPage && !projectPageUsed) {
      projectPageUsed = true;
      add('project', block.text, block.heading);
    } else if (/\d/.test(block.text)) {
      add('fact', block.text, block.heading);
    }
  }
  for (const photo of parsed.photos) {
    // The heading above a photo says nothing about what the photo shows.
    if (
      mentionsAny(photo.alt, core) &&
      !DECORATIVE_IMAGE.test(`${photo.alt} ${photo.src}`)
    ) {
      add('photo', photo.alt, photo.heading);
    }
  }
  for (const item of parsed.structured) {
    if (item.kind !== 'rating' && item.kind !== 'other') {
      add(item.kind, item.text, '');
    }
  }
  return out;
}

export function hasEnoughProof(items: Pick<ProofItem, 'kind'>[]): boolean {
  return (
    items.length >= MIN_PROOF_ITEMS &&
    items.some((item) => FIRST_HAND_KINDS.has(item.kind))
  );
}

/** Proof for a topic: what the owner told us, then what the site already says. */
export function collectProof(params: {
  queries: string[];
  pages: SitePageSource[];
  answers: OwnerAnswer[];
}): Pick<ProofSnapshot, 'items' | 'enough'> {
  const core = topicCoreTokens(params.queries);
  const candidates: Candidate[] = [
    ...params.answers.filter((row) => isUsefulAnswer(row.answer)).map((row) => ({
      kind: 'owner_answer' as const,
      text: row.answer.slice(0, MAX_PROOF_TEXT),
      from: row.question,
    })),
    ...(core.length > 0
      ? params.pages.flatMap((page) => pageCandidates(page, core))
      : []),
  ];

  // First-hand proof first, so the limits below never cut it in favour of general facts.
  candidates.sort(
    (a, b) =>
      Number(FIRST_HAND_KINDS.has(b.kind)) - Number(FIRST_HAND_KINDS.has(a.kind)),
  );
  // The same review in the text and in structured data is one piece of proof.
  const kept: { item: Candidate; words: string }[] = [];
  const seen = new Set<string>();
  for (const item of candidates) {
    if (kept.length === MAX_PROOF_ITEMS) {
      break;
    }
    const words = plain(item.text);
    if (seen.has(words)) {
      continue;
    }
    seen.add(words);
    const same = kept.findIndex(
      (row) => plainContains(row.words, words) || plainContains(words, row.words),
    );
    if (same === -1) {
      kept.push({ item, words });
    } else if (
      kept[same]!.item.kind === item.kind &&
      words.length > kept[same]!.words.length
    ) {
      kept[same] = { item, words };
    }
  }
  const items = kept.map(({ item }) => ({ id: proofId(item), ...item }));
  return { items, enough: hasEnoughProof(items) };
}

/** Questions for the kinds of first-hand proof the site does not have. */
export function suggestQuestions(topic: string, items: ProofItem[]): string[] {
  const has = (kind: ProofKind) => items.some((item) => item.kind === kind);
  const questions: string[] = [];
  if (!has('project')) {
    questions.push(
      `Which real job or project have you done for "${topic}"? What was it, when, and how did it turn out?`,
    );
  }
  if (!has('price')) {
    questions.push(
      `What does "${topic}" really cost with you, or what does the price depend on?`,
    );
  }
  if (!has('testimonial')) {
    questions.push(
      `Has a customer said something about "${topic}" that you may publish? Paste their exact words and the name to show.`,
    );
  }
  if (!has('photo')) {
    questions.push(
      `Do you have your own photos of "${topic}"? Say what each one shows and where the file is.`,
    );
  }
  return questions;
}
