import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import type { PackGuardContext } from '../../../core/sdk';
import { ALL_DAY, daysIn, isHoursLine, rangesIn, timesIn } from './opening-hours';
import { addressesInText, addressWords, nameWords, phoneDigits, phonesInText } from './normalize';
import { isBusinessProfileLink } from './page-details';
import { isOrganizationType, typesOf } from './schema-types';

export const BUSINESS_DETAILS_SOURCE_RULE_ID = 'business-details-source' as const;
export const BUSINESS_DETAILS_SOURCE_MESSAGE =
  'A phone number, address, opening hours, service area, position or profile link in this change is not on the site and was not given by the owner. Ask the owner: run.report with needsYou true and the question in waitingDetail.';

const SOURCE_FILE =
  /^\.(html?|m?[jt]sx?|cjs|vue|svelte|astro|mdx?|json|ya?ml|toml|njk|liquid|php|twig|hbs|ejs|erb|j2|txt)$/;
// A clinic can have a page tests/allergy.html, so in folders only code counts.
const TEST_FILE =
  /(^|\/)(tests?|__tests__|fixtures|e2e)\/(.*\/)?[^/]*\.(m?[jt]sx?|cjs|json)$|\.(test|spec|stories)\.\w+$/;
const SKIPPED_FOLDER =
  /^(\..*|node_modules|dist|build|out|coverage|vendor|tests?|__tests__|fixtures|e2e)$/;
const MAX_FILES = 5000;
const MAX_FILE_BYTES = 1_000_000;

type FactKind =
  | 'phone'
  | 'address'
  | 'postal'
  | 'place'
  | 'area'
  | 'time'
  | 'day'
  | 'hours'
  | 'position'
  | 'radius'
  | 'link';

interface Fact {
  kind: FactKind;
  value: string;
}

const KEYS: Record<string, FactKind> = {
  telephone: 'phone',
  faxNumber: 'phone',
  phone: 'phone',
  phoneNumber: 'phone',
  mobile: 'phone',
  tel: 'phone',
  fax: 'phone',
  streetAddress: 'address',
  street: 'address',
  address: 'address',
  postalCode: 'postal',
  zip: 'postal',
  addressLocality: 'place',
  areaServed: 'area',
  serviceArea: 'area',
  opens: 'time',
  closes: 'time',
  dayOfWeek: 'day',
  openingHours: 'hours',
  latitude: 'position',
  longitude: 'position',
  geoRadius: 'radius',
  hasMap: 'link',
  sameAs: 'link',
};
const KEY_NAMES = Object.keys(KEYS).join('|');

/** Types that only hold a part of whatever they stand in. */
const PART_TYPES = new Set([
  'PostalAddress',
  'ContactPoint',
  'OpeningHoursSpecification',
  'GeoCoordinates',
  'GeoCircle',
  'GeoShape',
  'Place',
  'Map',
]);
const SOMEONE_ELSE =
  /^(Person|Patient|Festival|Hackathon|Review|Book|Movie|City|State|Country|AdministrativeArea)$|(Event|Article|Posting|Series)$/;

/** Where the list or object that starts at `start` ends. */
function closingAt(text: string, start: number): number {
  let depth = 0;
  for (let i = start; i < text.length; i += 1) {
    if (text[i] === '[' || text[i] === '{') {
      depth += 1;
    } else if (text[i] === ']' || text[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        return i + 1;
      }
    }
  }
  return text.length;
}

/** The quoted text, number, list or object after a key; a whole line in YAML. */
function literalAt(text: string, start: number, yaml: boolean): string {
  const rest = text.slice(start, start + 5000);
  const quoted = /^(["'`])((?:\\.|(?!\1)[^\\])*)\1/.exec(rest);
  if (quoted) {
    return quoted[0];
  }
  if (/^[[{]/.test(rest)) {
    const block = rest.slice(0, closingAt(rest, 0));
    // YAML also writes [Ottawa, Kanata] without quotes.
    return yaml && /^\[[^"'{]*\]$/.test(block)
      ? JSON.stringify(block.slice(1, -1).split(',').map((value) => value.trim()))
      : block;
  }
  if (yaml) {
    const items = /^[ \t]*\n((?:[ \t]*- .*(?:\n|$))+)/.exec(rest)?.[1];
    const values = items
      ? items.split('\n').map((line) => line.replace(/^\s*- /, ''))
      : [rest.split('\n')[0]!];
    return JSON.stringify(
      values.map((value) => value.trim().replace(/^(["'])(.*)\1$/, '$2')).filter(Boolean),
    );
  }
  return /^-?\d[\d.]*/.exec(rest)?.[0] ?? '';
}

/**
 * The values in a literal. Of an object only `name` and `url` count: its other
 * keys are read by themselves, or are no contact details.
 */
function valuesIn(literal: string): string[] {
  if (/^-?\d/.test(literal)) {
    return [literal];
  }
  const values: string[] = [];
  let key = '';
  let end = 0;
  for (const match of literal.matchAll(/(["'`])((?:\\.|(?!\1)[^\\])*)\1/g)) {
    const between = literal.slice(end, match.index);
    key = /([\w$]+)\s*(?::|=>)[\s[{]*$/.exec(between)?.[1] ?? (/[{}]/.test(between) ? '' : key);
    end = match.index + match[0].length;
    if (/^\s*(:|=>)/.test(literal.slice(end))) {
      key = match[2]!;
    } else if (['', 'name', 'url'].includes(key)) {
      values.push(match[2]!);
    }
  }
  return values;
}

interface CodeObject {
  start: number;
  end: number;
  parent?: CodeObject;
  types: string[];
}

/** The objects in a text, with their `@type`. */
function readObjects(text: string): CodeObject[] {
  const objects: CodeObject[] = [];
  let inside: CodeObject | undefined;
  const parts =
    /[{}]|["']?@type["']?\s*(?::|=>)\s*(\[[^\][{}]{0,500}\]|["'][^"'\n]{0,200}["'])/g;
  for (const match of text.matchAll(parts)) {
    if (match[0] === '{') {
      inside = { start: match.index, end: Infinity, parent: inside, types: [] };
      objects.push(inside);
    } else if (match[0] === '}') {
      if (inside) {
        inside.end = match.index;
        inside = inside.parent;
      }
    } else if (inside) {
      const names = [...match[1]!.matchAll(/["']([^"']+)["']/g)].map(([, name]) => name);
      inside.types = typesOf({ '@type': names });
    }
  }
  return objects;
}

/**
 * Answers whether a position is in the details of the business, which is not
 * so inside a person, an event, an article or a city.
 */
function createOwnerCheck(text: string): (position: number) => boolean {
  const objects = readObjects(text);
  let next = 0;
  let inside: CodeObject | undefined;
  // Positions come in order.
  return (position) => {
    while (next < objects.length && objects[next]!.start < position) {
      inside = objects[next];
      next += 1;
    }
    while (inside && inside.end < position) {
      inside = inside.parent;
    }
    let owner = inside;
    for (let up = 0; owner && up < 20; up += 1) {
      const { types } = owner;
      if (types.length > 0 && !types.every((type) => PART_TYPES.has(type))) {
        return types.some(isOrganizationType) || !types.some((type) => SOMEONE_ELSE.test(type));
      }
      owner = owner.parent;
    }
    return true;
  };
}

/** A phone number, and no date or price: 613-555-0199, 555-0199, 020 7946 0999. */
const PHONE_SHAPE =
  '(?:(?:\\+?1[\\s.-]{0,3})?\\(?\\d{3}\\)?[\\s.-]{1,3}\\d{3}[\\s.-]{1,3}\\d{4}|\\d{3}[.-]\\d{4}|0\\d{1,4}(?:[\\s.]\\d{2,4}){2,4}|\\d{10})(?![\\w-])';
const PHONE_CUE = new RegExp(
  `(?:\\b(?:call|phone|tel|telephone|text|fax|mobile|cell|appelez|t[ée]l[ée]phone|t[ée]l)\\b\\.?[^\\d\\n"'\`=]{0,20}?)(${PHONE_SHAPE})`,
  'gi',
);
const CONTACT_FILE = /contact|footer|header|nous-joindre|coordonnees/i;
const PLACE_NAME = "[A-ZÀ-Ý][\\wÀ-ÿ'’-]*(?: [A-ZÀ-Ý][\\wÀ-ÿ'’-]*)*";
const AREA_IN_TEXT = new RegExp(
  `(?:[Pp]roudly serv(?:ing|es?)|[Ww]e serve|[Ss]ervice areas?:|[Nn]ous desservons) (?:the )?(${PLACE_NAME}(?:(?:, | and |, and | & | et )${PLACE_NAME})*)(?=\\s*(?:$|[^\\s\\w]|(?:since|for|with|from|and|as|in|depuis|et|families|homes|homeowners|businesses|residents|communities|customers|patients)\\b))`,
  'gm',
);
const NO_PLACE = /^(Canadian|American|British|Breakfast|Brunch|Lunch|Dinner)\b/;
/** "Ottawa Families" are people in Ottawa. */
const PEOPLE = / (families|homes|homeowners|businesses|residents|communities|customers|patients)$/i;

function isPhone(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  return (
    digits.length <= 15 &&
    (digits.length >= 7 || /\d{3}[\s.-][A-Z\d][A-Z\d-]{5,}/.test(value)) &&
    phoneDigits(value) !== ''
  );
}

/** Contact details of the business that a file writes out. */
function factsIn(source: string, path: string): Fact[] {
  const yaml = /\.(ya?ml|mdx?)$/i.test(path);
  // Example numbers in a form field and drawings are not contact details.
  const text = source
    .replace(/\bplaceholder["']?\s*[:=]\s*\{?(["'`]).*?\1/g, '')
    .replace(/<svg\b[^]*?<\/svg>/gi, '');
  const readable = plainText(text);
  const isAboutBusiness = createOwnerCheck(text);
  const facts: Fact[] = [];
  const add = (kind: FactKind, value: string): void => {
    facts.push({ kind, value: value.trim() });
  };

  const keyed = new RegExp(`(?<![\\w$-])["']?(${KEY_NAMES})["']?\\s*(?::\\s*[\\w<>|[\\]]+\\s*=(?!>)|:|=>|=)[ \\t]*`, 'g');
  for (const match of text.matchAll(keyed)) {
    const kind = KEYS[match[1]!]!;
    const literal = literalAt(text, match.index + match[0].length, yaml);
    // An object here is an address or a schema; its parts have keys of their own.
    const isObject = literal.startsWith('{') && kind !== 'area' && kind !== 'link';
    if (literal !== '' && !isObject && isAboutBusiness(match.index)) {
      valuesIn(literal).forEach((value) => add(kind, value));
    }
  }
  for (const [tag, name] of text.matchAll(
    new RegExp(`<[^<>]*\\bitemprop=["'](${KEY_NAMES})["'][^<>]*>(?:[^<]*)`, 'g'),
  )) {
    const value =
      /\b(?:content|href)=["']([^"']*)["']/.exec(tag)?.[1] ?? tag.slice(tag.indexOf('>') + 1);
    add(KEYS[name!]!, value);
  }
  for (const [, number] of text.matchAll(/\btel:(\+?[\w().%-]+)/g)) {
    add('phone', number!.replace(/%20/g, ' '));
  }
  for (const written of [text, readable]) {
    for (const [, number] of written.matchAll(PHONE_CUE)) {
      add('phone', number!);
    }
    phonesInText(written)
      .filter((number) => /^(\(|\+(?!1\D{0,3}[01]))/.test(number))
      .forEach((number) => add('phone', number));
  }
  for (const [url] of text.matchAll(/https?:\/\/[^\s"'`<>\\]+/g)) {
    if (isBusinessProfileLink(url)) {
      add('link', url);
    }
  }
  for (const line of readable.split('\n')) {
    if (isHoursLine(line)) {
      add('hours', line);
    }
  }
  for (const [, places] of readable.matchAll(AREA_IN_TEXT)) {
    if (!NO_PLACE.test(places!)) {
      add('area', places!.replace(PEOPLE, ''));
    }
  }
  // Elsewhere a street may be where a job was done.
  const contact = CONTACT_FILE.test(path)
    ? [text]
    : [...text.matchAll(/<(address|header|footer)\b[^]*?<\/\1>/gi)].map(([block]) => block);
  addressesInText(plainText(contact.join('\n'))).forEach(({ street, postal }) => {
    add('address', street!);
    if (postal) {
      add('postal', postal);
    }
  });
  return facts.filter(isFact);
}

/** Leaves out labels, such as `telephone: "Phone number"`, and `${phone}`. */
function isFact({ kind, value }: Fact): boolean {
  if (value === '' || /\$\{|\{\{|<\?/.test(value)) {
    return false;
  }
  switch (kind) {
    case 'phone':
      return isPhone(value);
    case 'address':
      return /\d/.test(value) || /^[A-ZÀ-Ý][\w'-]* (Street|St|Avenue|Ave|Road|Rd|Drive|Boulevard)\b/.test(value);
    case 'postal':
      return /\d/.test(value);
    case 'area':
      return !/^(service |serviced )?areas?\b/i.test(value);
    case 'link':
      return /^(https?:)?\/\//.test(value);
    default:
      return true;
  }
}

/** Text as a visitor reads it, with a table row on one line, and without tags, `&nbsp;` and the like. */
function plainText(text: string): string {
  return text
    .replace(/<\/(td|th|dt)>\s*(?=<(td|th|dd)\b)/gi, ' ')
    .replace(/<(br|dt|\/?(p|div|li|tr|h\d|section|footer|header))\b[^>]*>/gi, ' \n')
    .replace(/<[^<>]*>/g, ' ')
    .replace(/&(nbsp|#160|#xa0);/gi, ' ')
    .replace(/&(ndash|mdash|#8209|#8211|#8212);/gi, '-')
    .replace(/&amp;/gi, '&')
    .replace(/&#?\w+;/g, '');
}

interface FileChange {
  path: string;
  before: string;
  after: string;
}

/** Git writes unusual names as `"b/caf\303\251.html"`. */
function readGitPath(line: string): string {
  const quoted = /^"(.*)"$/.exec(line.trim())?.[1];
  if (quoted === undefined) {
    return line.trim();
  }
  const bytes = quoted.replace(/\\([0-7]{3})|\\(.)/g, (_, octal, char) =>
    octal ? String.fromCharCode(parseInt(octal, 8)) : char,
  );
  return Buffer.from(bytes, 'latin1').toString('utf8');
}

/** Each changed file as it was, by undoing the diff, and as it is now. */
function readChanges(ctx: PackGuardContext): FileChange[] {
  return ctx.diff
    .replace(/\r\n/g, '\n')
    .split(/^diff --git /m)
    .slice(1)
    .flatMap((part) => {
      const [head = '', ...hunks] = part.split(/^(?=@@ )/m);
      const name = /^\+\+\+ (.*)$/m.exec(head)?.[1];
      if (!name || name.trim() === '/dev/null') {
        return [{ path: '', before: hunks.join('\n').replace(/^-/gm, ''), after: '' }];
      }
      const path = readGitPath(name).replace(/^b\//, '');
      const file = join(ctx.workspacePath, path);
      const lines = existsSync(file)
        ? readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n')
        : hunks.flatMap((hunk) => hunk.split('\n').slice(1).filter((line) => /^[ +]/.test(line)).map((line) => line.slice(1)));
      const before: string[] = [];
      let at = 0;
      for (const hunk of hunks) {
        const [title = '', ...body] = hunk.split('\n');
        const start = existsSync(file)
          ? Math.max(0, Number(/\+(\d+)/.exec(title)?.[1] ?? 1) - 1)
          : at;
        before.push(...lines.slice(at, start));
        at = start;
        for (const line of body) {
          if (line.startsWith('-')) {
            before.push(line.slice(1));
          } else if (line.startsWith(' ') || line.startsWith('+')) {
            if (line.startsWith(' ')) {
              before.push(line.slice(1));
            }
            at += 1;
          }
        }
      }
      before.push(...lines.slice(at));
      return [{ path, before: before.join('\n'), after: lines.join('\n') }];
    });
}

function sourceFiles(root: string): string[] {
  const files: string[] = [];
  const folders = [root];
  while (folders.length > 0 && files.length < MAX_FILES) {
    const folder = folders.pop()!;
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory() && !SKIPPED_FOLDER.test(entry.name)) {
        folders.push(path);
      } else if (
        entry.isFile() &&
        SOURCE_FILE.test(extname(entry.name).toLowerCase()) &&
        entry.name !== 'package-lock.json' &&
        statSync(path).size <= MAX_FILE_BYTES
      ) {
        files.push(path);
      }
    }
  }
  return files;
}

/** What the site and the owner said before this change. */
function readEvidence(ctx: PackGuardContext, changes: FileChange[]): string {
  const changed = new Set(changes.map(({ path }) => path));
  const fromFiles = sourceFiles(ctx.workspacePath)
    .filter((path) => !changed.has(relative(ctx.workspacePath, path)))
    .map((path) => readFileSync(path, 'utf8'));
  const { siteContactDetails, ownerMessages } = (ctx.guardSupplement ?? {}) as {
    siteContactDetails?: () => unknown[];
    ownerMessages?: () => string[];
  };
  return [
    ...fromFiles,
    ...changes.map(({ before }) => before),
    // The crawl also sees details that come from a CMS and are in no file.
    JSON.stringify(siteContactDetails?.() ?? [], null, 1),
    ...(ownerMessages?.() ?? []),
  ].join('\n');
}

const HOURS_CONTEXT =
  /hours|\bopen|\bclose|heures|ouvert|ferm[ée]|week(days|ends?)|en semaine|fin de semaine|\bdaily|every ?day/i;

const REGION_WORDS = new Set(
  'canada usa us united states kingdom uk on ontario qc quebec bc british columbia ab alberta mb manitoba sk saskatchewan ns nova scotia nb new brunswick nl newfoundland labrador pe prince edward island'.split(
    ' ',
  ),
);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Answers whether the evidence holds a detail, however it is formatted there. */
function createLookup(evidence: string): (fact: Fact) => boolean {
  const text = `${evidence}\n${plainText(evidence)}`;
  const words = addressWords(text);
  const names = ` ${nameWords(text).join(' ')} `;
  const compact = text.toLowerCase().replace(/[\s-]/g, '');
  const vanity = (text.match(/\d{3}[\s.-][A-Z\d][A-Z\d-]{5,12}/g) ?? []).map(phoneDigits);
  const lines = text.split('\n');
  const aboutHours = lines
    .filter((_, i) =>
      lines
        .slice(Math.max(0, i - 2), i + 3)
        .some((near) => HOURS_CONTEXT.test(near) || daysIn(near).size > 0),
    )
    .join('\n');
  const knownTimes = timesIn(aboutHours);
  const knownDays = daysIn(aboutHours);
  const allDay = /24 hours|24\/7|closed|ferm[ée]/i.test(aboutHours);

  const phoneIsKnown = (value: string): boolean => {
    const digits = phoneDigits(value);
    // The site may write the number without its country code.
    const national = digits.length > 10 ? digits.slice(-10) : digits;
    return (
      vanity.some((number) => number.endsWith(national)) ||
      new RegExp(`${[...national].join('[\\s().–/-]{0,4}')}(?!\\d)`).test(text)
    );
  };
  const timeIsKnown = (value: string): boolean => {
    const [hours, minutes] = value.split(':').map(Number);
    const time = (hours! % 24) * 60 + (minutes || 0);
    return knownTimes.has(time) || (allDay && (time === 0 || time === 23 * 60 + 59));
  };
  const daysAreKnown = (value: string): boolean =>
    [...daysIn(value)].every((day) => knownDays.has(day));
  const addressIsKnown = (value: string): boolean => {
    const wanted = addressWords(value).filter(
      (word) => word !== 'unit' && !REGION_WORDS.has(word),
    );
    // The last of the leading numbers: in "4-123 Main St" 4 is the unit.
    const isNumber = (word: string | undefined): boolean => /^\d+[a-z]?$/.test(word ?? '');
    const number = wanted.find((word, i) => isNumber(word) && !isNumber(wanted[i + 1]));
    if (number === undefined) {
      return ` ${words.join(' ')} `.includes(` ${wanted.join(' ')} `);
    }
    return words.some(
      (word, i) =>
        word === number &&
        wanted.every((other) => words.slice(Math.max(0, i - 3), i + 13).includes(other)),
    );
  };
  const hasName = (value: string): boolean =>
    names.includes(` ${nameWords(value).join(' ')} `);
  const areaIsKnown = (value: string): boolean => {
    const parts = value
      .split(/,|&|\band\b|\bet\b/i)
      .map((part) => part.trim())
      .filter(Boolean);
    // "Ottawa, Ontario" only says more precisely which Ottawa.
    const isRegion = (part: string): boolean =>
      nameWords(part).every((word) => REGION_WORDS.has(word));
    return parts.every((part, i) => hasName(part) || (i > 0 && isRegion(part)));
  };

  return ({ kind, value }) => {
    switch (kind) {
      case 'phone':
        return phoneIsKnown(value);
      case 'address':
        return addressIsKnown(value);
      case 'postal':
        return compact.includes(value.toLowerCase().replace(/[\s-]/g, ''));
      case 'place':
        return hasName(value);
      case 'area':
        return areaIsKnown(value);
      case 'time':
        return !/\d/.test(value) || timeIsKnown(value);
      case 'day':
        return daysAreKnown(value.replace(/^https?:\/\/schema\.org\//, ''));
      case 'hours':
        return (
          rangesIn(value).every((time) => [...timesIn(time)].some((at) => knownTimes.has(at))) &&
          (!ALL_DAY.test(value) || ALL_DAY.test(aboutHours)) &&
          daysAreKnown(value)
        );
      case 'position':
        return text.includes(value.replace(/(\.\d{4})\d+$/, '$1'));
      case 'radius': {
        const metres = parseFloat(value);
        return new RegExp(`\\b(${metres}|${metres / 1000})\\b`).test(text);
      }
      case 'link': {
        const address = value.replace(/^(https?:)?\/\/(www\.)?/, '').replace(/\/$/, '');
        return new RegExp(`${escapeRegExp(address)}(?![\\w-])`, 'i').test(
          text.replace(/&amp;/g, '&'),
        );
      }
    }
  };
}

function factsOf(text: string, path: string): Fact[] {
  const facts = factsIn(text, path);
  // JSON-LD can stand inside a string, with every quote escaped.
  return text.includes('\\"') ? [...facts, ...factsIn(text.replace(/\\"/g, '"'), path)] : facts;
}

/**
 * Returns false when a change writes a contact detail of the business that is
 * neither on the site nor in a message from the owner.
 */
export function checkBusinessDetailsSource(ctx: PackGuardContext): boolean {
  const changes = readChanges(ctx);
  const added = new Map<string, Fact>();
  for (const { path, before, after } of changes) {
    if (!SOURCE_FILE.test(extname(path).toLowerCase()) || TEST_FILE.test(path)) {
      continue;
    }
    const known = new Set(factsOf(before, path).map((fact) => JSON.stringify(fact)));
    for (const fact of factsOf(after, path)) {
      const key = JSON.stringify(fact);
      if (!known.has(key)) {
        added.set(key, fact);
      }
    }
  }
  if (added.size === 0) {
    return true;
  }
  return [...added.values()].every(createLookup(readEvidence(ctx, changes)));
}
