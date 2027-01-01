import type { CheerioAPI } from 'cheerio';
import { addressesInText, phoneDigits, phonesInText, type PostalParts } from './normalize';

export type PageRegion = 'header' | 'footer' | 'body';

/** What a page shows visitors about the business, apart from its JSON-LD. */
export interface PageBusinessDetails {
  /** The language of the page, as in `fr`. */
  lang?: string;
  siteName?: string;
  phones?: { value: string; region: PageRegion }[];
  addresses?: (PostalParts & { region: PageRegion })[];
  /** The sentence that shows opening hours or the area served. */
  hours?: string;
  area?: string;
  /** Links to, or maps of, a place on Google Maps. */
  googleLinks?: string[];
  /** Links to profiles on social and review sites. */
  profiles?: string[];
}

const MAX_VALUES = 20;
const MAX_TEXT = 160;

const HEADER = 'header, nav, [role="banner"], #header, .header, .site-header';
const FOOTER = 'footer, [role="contentinfo"], #footer, .footer, .site-footer';
const CONTACT_PAGE = /contact|location|find-?us|visit|nous-joindre|coordonnees/i;

/** Links to profiles are short; longer ones do not fit in the evidence. */
const MAX_LINK = 120;

const DAY =
  '(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?s?|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|daily|every day|weekdays|tous les jours';
const CLOCK = '\\d{1,2}(?::\\d{2}\\s*(?:[ap]\\.?m\\b)?|\\s*[ap]\\.?m\\b|\\s?h(?:\\s?\\d{2})?\\b)';
const HOURS = new RegExp(`\\b(?:${DAY})\\b[^]{0,40}?\\b${CLOCK}|\\bopen 24 hours|\\b24/7\\b`, 'i');
const DAY_OR_CLOCK = new RegExp(`\\b(?:${DAY})\\b|\\b${CLOCK}|\\bclosed\\b|ferm[ée]`, 'i');
const AREA =
  /\b(?:(?:proudly )?serving|(?:service |serviced? )areas?|areas? (?:we )?served?|nous desservons|(?:secteurs?|zones?|régions?) desservi\w*)\b/i;

const PROFILE_HOST =
  /(^|\.)(facebook|instagram|linkedin|x|twitter|youtube|tiktok|pinterest|yelp|houzz|homestars|tripadvisor|bbb)\.(com|ca|org)$/;
const SHARE_LINK = /\/(sharer?|intent|shareArticle|pin\/create)\b/i;

export function isGoogleMapsUrl(url: string): boolean {
  return /^https?:\/\/((www\.|maps\.)?google\.[a-z.]{2,6}\/maps|maps\.google\.[a-z.]{2,6}\/|maps\.app\.goo\.gl\/|goo\.gl\/maps\/|(www\.)?g\.page\/|g\.co\/kgs\/|search\.google\.com\/local\/)/i.test(
    url,
  );
}

/**
 * A link that opens one business on Google. An address search, directions or
 * an embedded map do not.
 */
export function isBusinessProfileLink(url: string): boolean {
  return (
    isGoogleMapsUrl(url) &&
    (/^https?:\/\/(maps\.app\.goo\.gl|goo\.gl|(www\.)?g\.page|g\.co|search\.google\.com)\//i.test(
      url,
    ) ||
      /\/maps\/place\/|[?&](cid|ludocid|query_place_id|q=place_id)[=:]/i.test(url))
  );
}

/** Coordinates in a Google Maps link, as written there. */
export function coordinatesIn(url: string): string | undefined {
  const pin = /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/.exec(url);
  const embed = /!2d(-?\d+\.\d+)!3d(-?\d+\.\d+)/.exec(url);
  const view = /[@=](-?\d+\.\d+),(-?\d+\.\d+)/.exec(url);
  if (pin) {
    return `${pin[1]}, ${pin[2]}`;
  }
  if (embed) {
    return `${embed[2]}, ${embed[1]}`;
  }
  return view ? `${view[1]}, ${view[2]}` : undefined;
}

type Selection = ReturnType<CheerioAPI>;

const INLINE = new Set(
  'a abbr b bdi em i label mark small span strong sub sup time u'.split(' '),
);

/** Text with a new line per block, so that cells and paragraphs do not run together. */
function readText($: CheerioAPI, root: Selection): string {
  const parts: string[] = [];
  const visit = (node: Selection): void => {
    node.contents().each((_, child) => {
      if (child.type === 'text') {
        parts.push(child.data);
      } else if (
        child.type === 'tag' &&
        !['script', 'style', 'noscript', 'template', 'svg'].includes(child.name)
      ) {
        const gap = INLINE.has(child.name) ? ' ' : '\n';
        parts.push(gap);
        visit($(child));
        parts.push(gap);
      }
    });
  };
  visit(root);
  return parts
    .join('')
    .replace(/\s+/g, (space) => (space.includes('\n') ? '\n' : ' '))
    .trim();
}

function unique<T>(values: T[], key: (value: T) => string): T[] {
  return [...new Map(values.map((value) => [key(value), value])).values()].slice(
    0,
    MAX_VALUES,
  );
}

/** The line with the first match, and the lines after it that belong to it. */
function linesAt(
  text: string,
  pattern: RegExp,
  belongs: (line: string, previous: string) => boolean,
): string | undefined {
  const match = pattern.exec(text);
  if (!match) {
    return undefined;
  }
  const lines = text.slice(match.index, match.index + MAX_TEXT).split('\n');
  const end = lines.findIndex((line, i) => i > 0 && !belongs(line, lines[i - 1]!));
  return lines.slice(0, end < 0 ? undefined : end).join(' ').trim();
}

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function readBusinessDetails(
  $: CheerioAPI,
  finalUrl: string,
): PageBusinessDetails | undefined {
  const body = $('body');
  const regionOf = (el: Selection): PageRegion => {
    if (el.closest(FOOTER).length > 0) {
      return 'footer';
    }
    return el.closest(HEADER).length > 0 ? 'header' : 'body';
  };

  const phones: { value: string; region: PageRegion }[] = [];
  const addresses: (PostalParts & { region: PageRegion })[] = [];
  const readContacts = (el: Selection, region: PageRegion): void => {
    const text = readText($, el);
    phones.push(...phonesInText(text).map((value) => ({ value, region })));
    addresses.push(...addressesInText(text).map((parts) => ({ ...parts, region })));
  };

  $('a[href^="tel:" i]').each((_, el) => {
    const before = $(el).parent().text().split($(el).text())[0] ?? '';
    if (!/fax\W*$/i.test(before)) {
      const value = decode($(el).attr('href')!.replace(/^tel:/i, '')).trim();
      phones.push({ value, region: regionOf($(el)) });
    }
  });
  // Elsewhere in the text a number or address may be someone else's.
  $(`${HEADER}, ${FOOTER}, address, [itemprop="telephone"], [itemprop="address"]`).each(
    (_, el) => readContacts($(el), regionOf($(el))),
  );
  if (CONTACT_PAGE.test(new URL(finalUrl).pathname)) {
    const main = body.clone();
    main.find(`${HEADER}, ${FOOTER}`).remove();
    readContacts(main, 'body');
  }

  const links = $('a[href], iframe[src]')
    .toArray()
    .map((el) => ($(el).attr('href') ?? $(el).attr('src') ?? '').trim())
    .map((href) => (href.startsWith('//') ? `https:${href}` : href))
    .filter((href) => /^https?:\/\//i.test(href) && URL.canParse(href));
  const text = readText($, body);

  const details: PageBusinessDetails = {
    lang: $('html').attr('lang')?.slice(0, 2).toLowerCase(),
    siteName: $('meta[property="og:site_name"]').attr('content')?.trim(),
    phones: unique(
      phones.filter((phone) => phoneDigits(phone.value) !== ''),
      (phone) => `${phone.region} ${phoneDigits(phone.value)}`,
    ),
    addresses: unique(addresses, (address) => JSON.stringify(address)),
    hours: linesAt(text, HOURS, (line) => DAY_OR_CLOCK.test(line)),
    // Below a heading such as "Service areas" follows the list.
    area: linesAt(text, AREA, (_, previous) => previous.length < 20),
    googleLinks: unique(links.filter(isGoogleMapsUrl), String),
    profiles: unique(
      links.filter(
        (href) =>
          PROFILE_HOST.test(new URL(href).hostname.toLowerCase()) &&
          new URL(href).pathname.length > 1 &&
          !SHARE_LINK.test(href) &&
          href.length <= MAX_LINK,
      ),
      String,
    ),
  };
  const shown = Object.entries(details).filter(([, value]) => value?.length);
  return shown.length > 0 ? Object.fromEntries(shown) : undefined;
}
