import type { PackProposedClaim, PackReviewedClaim } from '../../../core/sdk';
import { readPageBlocks } from './page-blocks';
import type { ProofItem, SitePageSource } from './proof';
import {
  contains,
  isNegated,
  numbersIn,
  plain,
  plainContains,
  quotesIn,
  saysVerbatim,
  splitSentences,
} from './text-match';
import { countWords } from './tokens';
import { contentTokens, foldText } from './topic';

/** Fewer words than this say too little to look for on the site. */
const MIN_CLAIM_WORDS = 3;
/** Share of the words of a claim that its source must contain. */
const MIN_SHARED_WORDS = 0.75;
/** "Step 2" and "3." number the page itself; they state nothing. */
const ORDINAL_LABEL = /^\s*\d+[.)]\s|\b(?:step|part|tip|option)\s+\d+\b/gi;
const NUMBER_IN_WORDS =
  /\b(?:ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|dozens?|hundreds?|thousands?|millions?|number one|(?:one|two|three|four|five|six|seven|eight|nine) (?:out of|in) \w+)\b/gi;
/** Wording that states a qualification or a record a reader would rely on. */
const QUALIFICATION =
  /\b(certified|certification|licen[sc]ed|insured|bonded|qualified|accredited|approved by|endorsed|members? of|award(?:ed|s|-winning)?|guaranteed?|warranty|warranties|decades?|founded|established|family[- ]owned|trusted by|top[- ]rated|degrees? in|(?:bachelor|master|engineering)['’]?s? degree|diplomas?)\b/gi;
/** Numbers and findings of others, also when no figure is given. */
const STATISTIC =
  /\b(?:according to|(?:studies|research|surveys?|statistics|data) (?:shows?|found|finds?|suggests?|proves?))\b/i;
const RESULT =
  /\b(?:customers? (?:say|said)|(?:we|our team)(?: have| has|['’]ve|['’]s)? (?:built|completed|delivered|finished|helped|installed|renovated|repaired|worked))\b/i;
/** Where the business works, or for whom: "serving Toronto", "based in Hull". */
const PLACE =
  /\b(?:[Ss]erv(?:es?|ing)|[Cc]over(?:s|ing)?|[Bb]ased|[Ll]ocated|[Oo]ffices?|[Ll]ocations?|[Ww]ork(?:s|ed|ing)?)\b[^.!?]{0,30}?\s\p{Lu}\p{L}/u;
/** A capital inside a sentence: a place, a person or a brand. */
const NAME = /(?<=[\p{L}\p{N},;:]\s)\p{Lu}[\p{L}\p{N}]+/gu;

function matches(text: string, pattern: RegExp): string[] {
  return (text.match(pattern) ?? []).map(foldText);
}

/**
 * Does the source back the whole claim? It needs the same numbers, quotes,
 * qualifications, names and sense, and nearly all of the words. When in doubt
 * the answer is no: the owner then reads the claim.
 */
export function sourceSupportsClaim(claim: string, fullSource: string): boolean {
  if (contains(fullSource, claim)) {
    return saysVerbatim(fullSource, claim);
  }
  // "There were no delays" next to the claim does not deny it.
  const source = splitSentences(fullSource)
    .filter((sentence) => isNegated(sentence) === isNegated(claim))
    .join(' ');
  const includesAll = (wanted: string[], known: string[]) =>
    wanted.every((value) => known.includes(value));
  const sourceTokens = contentTokens(source);
  if (
    !includesAll(numbersIn(claim), numbersIn(source)) ||
    !includesAll(matches(claim, QUALIFICATION), matches(source, QUALIFICATION)) ||
    !includesAll((claim.match(NAME) ?? []).flatMap(contentTokens), sourceTokens) ||
    !quotesIn(claim).every((quote) => contains(source, quote))
  ) {
    return false;
  }
  const words = [...new Set(contentTokens(claim))];
  const shared = words.filter((word) => sourceTokens.includes(word)).length;
  return shared >= words.length * MIN_SHARED_WORDS;
}

function needsSource(sentence: string): boolean {
  const text = sentence.replace(ORDINAL_LABEL, '');
  return (
    /\d/.test(text) ||
    matches(text, NUMBER_IN_WORDS).length > 0 ||
    matches(text, QUALIFICATION).length > 0 ||
    RESULT.test(text) ||
    STATISTIC.test(text) ||
    PLACE.test(text) ||
    quotesIn(text).length > 0
  );
}

export interface PageStatement {
  text: string;
  /** Someone else's words, so only the exact words will do. */
  testimonial: boolean;
}

/** Statements on the page that need a source, found without relying on the agent. */
export function findPageClaims(html: string): PageStatement[] {
  const page = readPageBlocks(html);
  const found: PageStatement[] = [];
  const scan = (text: string): void => {
    for (const sentence of splitSentences(text)) {
      if (!sentence.includes('©') && needsSource(sentence)) {
        found.push({ text: sentence, testimonial: false });
      }
    }
  };
  scan(page.title);
  page.descriptions.forEach(scan);
  page.labels.forEach(scan);
  for (const block of page.blocks) {
    if (block.role === 'testimonial') {
      found.push({ text: block.text, testimonial: true });
    } else {
      scan(block.text);
    }
  }
  page.photos.forEach((photo) => scan(photo.alt));
  for (const item of page.structured) {
    if (item.kind === 'faq' || item.kind === 'other') {
      scan(item.text);
    } else {
      found.push({ text: item.text, testimonial: item.kind === 'testimonial' });
    }
  }
  const seen = new Set<string>();
  return found.filter(({ text }) => {
    const key = plain(text);
    if (!key || seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function isListed(statement: PageStatement, claims: string[]): boolean {
  if (claims.some((claim) => contains(claim, statement.text))) {
    return true;
  }
  if (statement.testimonial) {
    return false;
  }
  const parts = claims.filter((claim) => contains(statement.text, claim));
  return parts.length > 0 && sourceSupportsClaim(statement.text, parts.join('. '));
}

interface SiteText {
  path: string;
  text: string;
  words: string;
}

/** Read once per review: a site can have hundreds of pages. */
function readSiteText(pages: SitePageSource[]): SiteText[] {
  return pages.flatMap((page) =>
    readPageBlocks(page.source).blocks.map((block) => ({
      path: page.path,
      text: block.text,
      words: plain(block.text),
    })),
  );
}

/** The page that already made the same statement, word for word, before this change. */
function findOnSite(claim: string, site: SiteText[]): PackReviewedClaim | null {
  if (countWords(claim) < MIN_CLAIM_WORDS) {
    return null;
  }
  const words = plain(claim);
  const match = site.find(
    (block) =>
      plainContains(block.words, words) && saysVerbatim(block.text, claim),
  );
  return match
    ? {
        text: claim,
        status: 'sourced',
        sourceKind: 'site',
        sourceFrom: match.path,
        sourceText: match.text,
      }
    : null;
}

export interface ChangedPage {
  html: string;
  /** Its content before this change; absent for a new file. */
  previousHtml?: string;
}

/** Every factual claim a change adds, with where it came from or a mark that nothing backs it. */
export function reviewPageClaims(params: {
  proposed: PackProposedClaim[];
  proof: ProofItem[];
  changedPages: ChangedPage[];
  /** Changed files whose text cannot be read, by path. */
  uncheckedFiles: string[];
  /** The site as it was before this change. */
  sitePages: SitePageSource[];
}): PackReviewedClaim[] {
  const site = readSiteText(params.sitePages);
  const statements = params.changedPages.flatMap((page) => {
    const before = new Set(
      page.previousHtml === undefined
        ? []
        : findPageClaims(page.previousHtml).map((row) => plain(row.text)),
    );
    return findPageClaims(page.html).filter((row) => !before.has(plain(row.text)));
  });
  const testimonials = statements.filter((row) => row.testimonial);

  const reviewed = params.proposed.map((claim): PackReviewedClaim => {
    const item = claim.source
      ? params.proof.find((row) => row.id === claim.source)
      : undefined;
    if (!item) {
      return (
        findOnSite(claim.text, site) ?? { text: claim.text, status: 'no_source' }
      );
    }
    const mustBeExact =
      item.kind === 'testimonial' ||
      testimonials.some((row) => contains(row.text, claim.text));
    const supported = mustBeExact
      ? saysVerbatim(item.text, claim.text)
      : sourceSupportsClaim(claim.text, item.text);
    return {
      text: claim.text,
      status: supported ? 'sourced' : 'source_mismatch',
      sourceKind: item.kind,
      sourceFrom: item.from,
      sourceText: item.text,
    };
  });
  const listed = params.proposed.map((claim) => claim.text);
  const missed = statements
    .filter((statement) => !isListed(statement, listed))
    .map(
      ({ text }): PackReviewedClaim =>
        findOnSite(text, site) ?? { text, status: 'not_listed' },
    );
  const unchecked = params.uncheckedFiles.map(
    (text): PackReviewedClaim => ({ text, status: 'not_checked' }),
  );
  return [...reviewed, ...missed, ...unchecked];
}
