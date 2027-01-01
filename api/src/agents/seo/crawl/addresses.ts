import type { CheerioAPI } from 'cheerio';
import { isOrganizationType, typesOf } from '../local-business/schema-types';
import { normalizeUrl } from './parse-html';
import type { AddressOwner, AddressPlace, JsonLdBlock, PageAddress } from './types';

const META_PLACES: Record<string, AddressPlace> = {
  'og:url': 'og:url',
  'og:image': 'og:image',
  'og:image:url': 'og:image',
  'og:image:secure_url': 'og:image',
  'twitter:url': 'twitter:url',
  'twitter:image': 'twitter:image',
  'twitter:image:src': 'twitter:image',
};

/** Types that describe the page or the site it is on. */
const PAGE_TYPE = /^(WebSite|Blog|BlogPosting)$|(Page|Article)$/;
/** Properties that lead from a node to the page or site it is on. */
const OWN_PROPERTIES = new Set(['@graph', 'isPartOf', 'mainEntity', 'mainEntityOfPage']);
const MAX_DEPTH = 12;
const MAX_ADDRESSES = 200;

type JsonNode = Record<string, unknown>;

function isNode(value: unknown): value is JsonNode {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [value];
}

function ownerOf(node: JsonNode, isTop: boolean): AddressOwner {
  const types = typesOf(node);
  if (!isTop) {
    return 'other';
  }
  if (types.some((type) => PAGE_TYPE.test(type))) {
    return 'site';
  }
  return types.some(isOrganizationType) ? 'business' : 'other';
}

/** The addresses in `image` and `logo`, which hold text or an ImageObject. */
function imageAddresses(value: unknown): string[] {
  return list(value).flatMap((entry) =>
    (isNode(entry) ? [entry.url, entry.contentUrl] : [entry])
      .flatMap(list)
      .filter((address): address is string => typeof address === 'string'),
  );
}

function readJsonLd(
  blocks: JsonLdBlock[],
  add: (place: AddressPlace, value: string, owner: AddressOwner) => void,
): void {
  const visit = (value: unknown, isTop: boolean, depth: number): void => {
    if (depth > MAX_DEPTH) {
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((entry) => visit(entry, isTop, depth + 1));
      return;
    }
    if (!isNode(value)) {
      return;
    }
    const owner = ownerOf(value, isTop);
    for (const [key, place] of [
      ['@id', 'JSON-LD @id'],
      ['url', 'JSON-LD url'],
    ] as const) {
      for (const address of list(value[key])) {
        if (typeof address === 'string') {
          add(place, address, owner);
        }
      }
    }
    imageAddresses(value.image).forEach((address) => add('JSON-LD image', address, 'other'));
    imageAddresses(value.logo).forEach((address) => add('JSON-LD logo', address, 'other'));
    for (const [key, child] of Object.entries(value)) {
      if (key !== 'image' && key !== 'logo') {
        visit(child, isTop && OWN_PROPERTIES.has(key), depth + 1);
      }
    }
  };
  blocks.forEach((block) => visit(block.parsed, true, 0));
}

/** Addresses in the page that visitors do not see: Open Graph, Twitter and JSON-LD. */
export function readAddresses(
  $: CheerioAPI,
  base: URL,
  jsonLd: JsonLdBlock[],
): PageAddress[] {
  const found = new Map<string, PageAddress>();
  const add = (place: AddressPlace, value: string, owner: AddressOwner): void => {
    // A forgotten `https://` would make it a path on this site.
    const address = value.trim().replace(/^(?=www\.)/i, 'https://');
    const url = address === '' ? null : normalizeUrl(address, base);
    const key = `${place} ${owner} ${url}`;
    if (url && found.size < MAX_ADDRESSES) {
      found.set(key, { place, url, owner });
    }
  };
  $('meta[property], meta[name]').each((_, el) => {
    const name = ($(el).attr('property') ?? $(el).attr('name') ?? '').trim().toLowerCase();
    if (Object.hasOwn(META_PLACES, name)) {
      const place = META_PLACES[name]!;
      add(place, $(el).attr('content') ?? '', place.endsWith(':url') ? 'site' : 'other');
    }
  });
  readJsonLd(jsonLd, add);
  return [...found.values()];
}
