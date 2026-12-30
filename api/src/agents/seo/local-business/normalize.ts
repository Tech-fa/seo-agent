const KEYPAD = ['abc', 'def', 'ghi', 'jkl', 'mno', 'pqrs', 'tuv', 'wxyz'];

/**
 * The digits of a phone number, without extension, `00` or trunk zero.
 * Returns '' for short numbers such as 911, which are no business's own.
 */
export function phoneDigits(value: string): string {
  const digits = value
    .replace(/^tel:/i, '')
    .toLowerCase()
    .replace(/(;ext=|,|\b(ext|extension|poste)\b\.?|\bx|#)\s*:?\s*\d+\s*$/, '')
    .replace(/\(0\)/, '')
    .replace(/[a-z]/g, (letter) =>
      String(KEYPAD.findIndex((key) => key.includes(letter)) + 2),
    )
    .replace(/\D/g, '')
    .replace(/^0+/, '');
  return digits.length >= 7 ? digits : '';
}

/** `(613) 555-0100` and `+1 613-555-0100` are the same number. */
export function samePhone(a: string, b: string): boolean {
  const [short = '', long = ''] = [phoneDigits(a), phoneDigits(b)].sort(
    (x, y) => x.length - y.length,
  );
  return short !== '' && long.endsWith(short);
}

const STREET_WORDS: Record<string, string> = {
  street: 'st',
  avenue: 'ave',
  av: 'ave',
  road: 'rd',
  drive: 'dr',
  boulevard: 'blvd',
  boul: 'blvd',
  lane: 'ln',
  court: 'ct',
  crescent: 'cres',
  place: 'pl',
  parkway: 'pkwy',
  highway: 'hwy',
  square: 'sq',
  terrace: 'terr',
  circle: 'cir',
  chemin: 'ch',
  north: 'n',
  south: 's',
  east: 'e',
  west: 'w',
  nord: 'n',
  sud: 's',
  est: 'e',
  ouest: 'w',
  o: 'w',
  suite: 'unit',
  ste: 'unit',
  bureau: 'unit',
  apartment: 'unit',
  apt: 'unit',
  '#': 'unit',
  saint: 'st',
  sainte: 'unit', // as "Ste" is
  first: '1st',
  second: '2nd',
  third: '3rd',
  fourth: '4th',
  fifth: '5th',
  sixth: '6th',
  seventh: '7th',
  eighth: '8th',
  ninth: '9th',
  tenth: '10th',
};

/** Lower-case words without accents or punctuation, with `Street` as `st`. */
export function addressWords(value: string): string[] {
  return plainWords(value.replace(/#/g, ' # ')).map(
    (word) => STREET_WORDS[word] ?? word,
  );
}

function plainWords(value: string): string[] {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f'’.]/g, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}#]+/u)
    .filter((word) => word !== '');
}

export interface PostalParts {
  street?: string;
  postal?: string;
  locality?: string;
}

function samePostal(a: string, b: string): boolean {
  const compact = (value: string): string =>
    value
      .toUpperCase()
      .replace(/^(\d{5})-\d{4}$/, '$1')
      .replace(/[^A-Z0-9]/g, '');
  return compact(a) === compact(b);
}

function contains(words: string[], other: string[]): boolean {
  return other.every((word) => words.includes(word));
}

/**
 * False only when the two really differ. A missing unit number or postal code
 * is less detail, not another address.
 */
export function sameAddress(a: PostalParts, b: PostalParts): boolean {
  if (a.postal && b.postal && !samePostal(a.postal, b.postal)) {
    return false;
  }
  if (a.street && b.street) {
    const [first, second] = [addressWords(a.street), addressWords(b.street)];
    if (!contains(first, second) && !contains(second, first)) {
      return false;
    }
  }
  if (a.locality && b.locality && !(a.postal && b.postal)) {
    return addressWords(a.locality).join(' ') === addressWords(b.locality).join(' ');
  }
  return true;
}

const LEGAL_WORDS = new Set([
  'the',
  'inc',
  'incorporated',
  'ltd',
  'limited',
  'llc',
  'llp',
  'corp',
  'corporation',
  'co',
  'ltee',
  'enr',
]);

export function nameWords(value: string): string[] {
  return plainWords(
    value
      .replace(/&(#0?38|amp);|&(?!#?\w+;)|\+/gi, ' and ')
      .replace(/&#?\w+;/g, '')
      .replace(/\.(com|ca|net|org|co\.uk)\b/gi, ' '),
  ).filter((word) => !LEGAL_WORDS.has(word));
}

/** `Acme Dental`, `Acme Dental Inc.`, `acmedental.ca` and `Acme Dental Kanata` match. */
export function sameName(a: string, b: string): boolean {
  const [first, second] = [nameWords(a), nameWords(b)];
  if (first.length === 0 || second.length === 0) {
    return a.trim() === b.trim();
  }
  return (
    contains(first, second) ||
    contains(second, first) ||
    first.join('') === second.join('')
  );
}

const NORTH_AMERICAN =
  '(?:\\+?1[\\s.-]{0,2})?(?:\\(\\d{3}\\)\\s*|\\d{3}[\\s.–-]{1,3})\\d{3}[\\s.–-]{1,3}\\d{4}';
const INTERNATIONAL = '\\+\\d{1,3}(?:[\\s.()–-]{0,3}\\d){7,12}';
const PHONE_IN_TEXT = new RegExp(
  `(?<![\\d./-])(?:${INTERNATIONAL}|${NORTH_AMERICAN})(?![\\d/-])`,
  'g',
);
const FAX = /(fax|t[ée]l[ée]c(opieur)?)\s*[.:]?\s*$/i;

/** 1-800 and the like: a second line next to a local number. */
export function isTollFree(phone: string): boolean {
  return /^1?8(00|33|44|55|66|77|88)\d{7}$/.test(phoneDigits(phone));
}

/** Phone numbers written out in text, fax numbers left out. */
export function phonesInText(text: string): string[] {
  return [...text.matchAll(PHONE_IN_TEXT)]
    .filter((match) => !FAX.test(text.slice(Math.max(0, match.index - 20), match.index)))
    .map((match) => match[0].trim());
}

/** `street`, `Street` and `STREET`, but no other mix. */
function anyCase(words: string): string {
  return words
    .split(' ')
    .flatMap((word) => [word, word[0]!.toUpperCase() + word.slice(1), word.toUpperCase()])
    .join('|');
}

/** Names have capitals, so "25 years of paving the way" is no address. */
const STREET_NAME = "(?:[A-ZÀ-Ý]|\\d+(?:st|nd|rd|th)\\b)[\\wÀ-ÿ.'’-]*";
const STREET_IN_TEXT = new RegExp(
  [
    // 123 Main St, 45B Old Mill Road West
    `(?<!\\w)\\d+[A-Za-z]?(?:-\\d+)?\\s+(?!(?:${anyCase('year years minute minutes min hour hours day days')})\\b)(?:${STREET_NAME}\\s+){1,4}?(?:${anyCase('street st avenue ave av road rd drive dr boulevard blvd lane ln way court ct crescent cres place pl parkway pkwy highway hwy circle square terrace trail')})\\b\\.?(?:\\s+(?:${anyCase('north south east west n s e w')})\\b)?`,
    // 45, rue Principale
    `(?<!\\w)\\d+[A-Za-z]?,?\\s+(?:${anyCase('rue boulevard boul avenue av chemin ch route place')})\\b\\.?\\s+(?:(?:de|du|des|la|le|les)\\s+|[dl]['’]){0,2}${STREET_NAME}(?:\\s+(?:${anyCase('nord sud est ouest')}))?`,
  ].join('|'),
  'g',
);
const POSTAL_IN_TEXT =
  /\b[ABCEGHJ-NPRSTVXY]\d[A-Z][ -]?\d[A-Z]\d\b|\b[A-Z]{2},?\s+(\d{5}(?:-\d{4})?)\b|\b[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2}\b/;

/** Street addresses written out in text, each with the postal code that follows it. */
export function addressesInText(text: string): PostalParts[] {
  const streets = [...text.matchAll(STREET_IN_TEXT)];
  return streets.map((match, i) => {
    const after = text.slice(
      match.index + match[0].length,
      Math.min(streets[i + 1]?.index ?? Infinity, match.index + 200),
    );
    const postal = POSTAL_IN_TEXT.exec(after);
    return {
      street: match[0].trim(),
      ...(postal ? { postal: postal[1] ?? postal[0] } : {}),
    };
  });
}
