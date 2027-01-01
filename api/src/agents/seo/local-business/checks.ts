import type { CrawlFindingCategory, FindingSeverity, PageFacts } from '../crawl/types';
import {
  findOwnBusiness,
  list,
  type BusinessNode,
  type OwnBusiness,
} from './businesses';
import { isTollFree, sameAddress, sameName, samePhone, type PostalParts } from './normalize';
import {
  coordinatesIn,
  isBusinessProfileLink,
  type PageBusinessDetails,
  type PageRegion,
} from './page-details';
import { isOrganizationType, typesOf } from './schema-types';

export interface LocalBusinessFinding {
  category: CrawlFindingCategory;
  severity: FindingSeverity;
  url: string;
  evidence: Record<string, unknown>;
  detail: string;
}

/** Tool answers are cut at 2,000 characters, so evidence stays short. */
const MAX_PAGES_SHOWN = 3;
const MAX_VALUES_SHOWN = 6;
/** More unknown numbers or addresses than this on one page is a list of others. */
const MAX_UNKNOWN_PER_PAGE = 3;

const MAX_SHOWN = 200;
const CONTACT_PAGE = /contact|nous-joindre|coordonnees/i;

const ASK_OWNER = 'Where siteShows is null, the site does not show it: ask the owner, never guess.';

type PageWithDetails = PageFacts & { business: PageBusinessDetails };

interface RecommendedProperty {
  name: string;
  /** Other ways schema.org lets a site write the same thing. */
  aliases?: string[];
  use: string;
  /** Where the site already shows it, if it does. */
  find: (page: PageBusinessDetails) => string | undefined;
}

const RECOMMENDED: RecommendedProperty[] = [
  {
    name: 'telephone',
    use: 'the main number, with country and area code',
    find: (page) => page.phones?.[0]?.value,
  },
  {
    name: 'openingHoursSpecification',
    use: 'opening hours per day',
    find: (page) => page.hours,
  },
  {
    name: 'geo',
    use: 'latitude and longitude, at least 5 decimals',
    find: (page) => page.googleLinks?.map(coordinatesIn).find(Boolean),
  },
  {
    name: 'areaServed',
    aliases: ['serviceArea'],
    use: 'the places served, if the business goes to its customers',
    find: (page) => page.area,
  },
  {
    name: 'hasMap',
    aliases: ['map', 'maps'],
    use: 'a link to the business on a map',
    find: (page) => page.googleLinks?.find(isBusinessProfileLink),
  },
  {
    name: 'sameAs',
    use: 'links to its own profiles on other sites',
    // As many as fit, each in full.
    find: (page) =>
      page.profiles?.reduce((shown, link) =>
        shown.length + link.length < MAX_SHOWN ? `${shown} ${link}` : shown,
      ),
  },
];

function hasValue(value: unknown): boolean {
  return list(value).some((entry) =>
    typeof entry === 'string' ? entry.trim() !== '' : entry !== false,
  );
}

function hasProperty(node: Record<string, unknown>, property: RecommendedProperty): boolean {
  const place = list(node.location)[0] as Record<string, unknown> | undefined;
  return [property.name, ...(property.aliases ?? [])].some(
    (key) => hasValue(node[key]) || (key === 'geo' && hasValue(place?.geo)),
  );
}

/** The marked-up places of a business: one entry per address. */
function groupByPlace(nodes: BusinessNode[]): BusinessNode[][] {
  const places: BusinessNode[][] = [];
  for (const node of nodes.filter((entry) => entry.address)) {
    const place = places.find((group) =>
      sameAddress(group[0]!.address!, node.address!),
    );
    if (place) {
      place.push(node);
    } else {
      places.push([node]);
    }
  }
  const withoutAddress = nodes.filter((entry) => !entry.address);
  if (places.length <= 1) {
    return [[...(places[0] ?? []), ...withoutAddress]];
  }
  return places;
}

/** Half a link leads nowhere, so a long one is left out. */
function shorten(value: string): string {
  return value.length <= MAX_SHOWN ? value : 'a link that is too long to show';
}

function recommendedDetails(
  business: OwnBusiness,
  pages: PageWithDetails[],
): LocalBusinessFinding[] {
  const places = groupByPlace(business.nodes.filter((node) => node.isLocal));
  const missing = RECOMMENDED.flatMap((property) => {
    const without = places.filter(
      (place) => !place.some(({ node }) => hasProperty(node, property)),
    );
    if (without.length === 0) {
      return [];
    }
    const on = [...new Set(without.map((place) => place[0]!.page))];
    // With several places, only the page about a place can speak for it.
    const source = pages.find(
      (page) =>
        (places.length === 1 || on.includes(page.finalUrl)) &&
        property.find(page.business),
    );
    return [
      {
        property: property.name,
        use: property.use,
        ...(places.length > 1 ? { missingOn: on.slice(0, MAX_PAGES_SHOWN) } : {}),
        ...(source
          ? { siteShows: shorten(property.find(source.business)!), on: source.finalUrl }
          : { siteShows: null }),
      },
    ];
  });
  if (missing.length === 0) {
    return [];
  }
  return [
    {
      category: 'recommended-business-details',
      severity: 'low',
      url: business.url,
      evidence: {
        summary: `Recommended, not required: ${missing.map((entry) => entry.property).join(', ')}.`,
        required: false,
        business: business.name,
        missing,
        next: ASK_OWNER,
      },
      detail: 'missing',
    },
  ];
}

interface Sighting<T> {
  value: T;
  page: string;
  /** `JSON-LD`, `og:site_name` or the part of the page. */
  where: string;
}

/**
 * Values the site shows that differ from the ones it marks up, or from the
 * most common one when it marks up none. Not a difference:
 * - a value that stands next to a known one in the same part of a page: a
 *   second line or branch, also elsewhere if that is so on half of its pages;
 * - a value in the text of a single page whose header or footer shows a known
 *   one: a colleague, a branch or someone else. Contact pages do count.
 */
function differingOnPages<T>(
  known: T[],
  shown: { page: string; values: { value: T; region: PageRegion }[] }[],
  same: (a: T, b: T) => boolean,
): Sighting<T>[] {
  const isMain = (value: T): boolean => known.some((other) => same(other, value));
  const others = groupSame(
    shown.flatMap(({ page, values }) =>
      values
        .filter(({ value }) => !isMain(value))
        .map(({ value, region }) => ({
          value,
          page,
          accepted: values.some((other) => other.region === region && isMain(other.value)),
        })),
    ),
    (a, b) => same(a.value, b.value),
  );
  const isAccepted = (value: T): boolean =>
    others.some((group) => same(group[0]!.value, value) && group.filter(({ accepted }) => accepted).length * 2 >= group.length);
  const isOnOnePage = (value: T): boolean =>
    others.some(
      (group) =>
        same(group[0]!.value, value) && group.every(({ page }) => page === group[0]!.page),
    );
  return shown.flatMap(({ page, values }) => {
    const hasMainAround = values.some(
      ({ value, region }) => region !== 'body' && isMain(value),
    );
    const unknown = values.filter(
      ({ value, region }) =>
        !isMain(value) &&
        !isAccepted(value) &&
        !values.some((other) => other.region === region && isMain(other.value)) &&
        !(
          region === 'body' &&
          hasMainAround &&
          isOnOnePage(value) &&
          !CONTACT_PAGE.test(new URL(page).pathname)
        ),
    );
    const distinct = unknown.filter(
      (entry, i) => unknown.findIndex((other) => same(other.value, entry.value)) === i,
    );
    return distinct.length > MAX_UNKNOWN_PER_PAGE
      ? []
      : unknown.map(({ value, region }) => ({ value, page, where: region }));
  });
}

function groupSame<T>(values: T[], same: (a: T, b: T) => boolean): T[][] {
  const groups: T[][] = [];
  for (const value of values) {
    const group = groups.find(([first]) => same(first!, value));
    if (group) {
      group.push(value);
    } else {
      groups.push([value]);
    }
  }
  return groups;
}

function mostCommon<T>(values: T[], same: (a: T, b: T) => boolean): T[] {
  const [largest] = groupSame(values, same).sort((a, b) => b.length - a.length);
  return largest ? [largest[0]!] : [];
}

function markedUp<T>(node: BusinessNode, value: T): Sighting<T>[] {
  return node.pages.map((page) => ({ value, page, where: 'JSON-LD' }));
}

function mismatch<T>(
  business: OwnBusiness,
  field: 'name' | 'address' | 'phone',
  sightings: Sighting<T>[],
  same: (a: T, b: T) => boolean,
  show: (value: T) => string,
): LocalBusinessFinding[] {
  const groups = groupSame(sightings, (a, b) => same(a.value, b.value));
  if (groups.length < 2) {
    return [];
  }
  const values = groups.map((group) => {
    const pages = [...new Set(group.map((entry) => entry.page))];
    return {
      value: show(group[0]!.value),
      in: [...new Set(group.map((entry) => entry.where))].join(', '),
      pages: pages.slice(0, MAX_PAGES_SHOWN),
      pageCount: pages.length,
    };
  });
  return [
    {
      category: 'business-details-mismatch',
      severity: 'medium',
      url: business.url,
      evidence: {
        summary: `The site shows ${groups.length} different values for the business ${field}.`,
        field,
        values: values.slice(0, MAX_VALUES_SHOWN),
        next: 'Ask the owner which is right, or whether they belong to different places or lines. Never pick one.',
      },
      detail: field,
    },
  ];
}

/** Two marked-up nodes speak about one place when no address says otherwise. */
function aboutOnePlace(a: BusinessNode, b: BusinessNode, places: number): boolean {
  return a.address && b.address ? sameAddress(a.address, b.address) : places <= 1;
}

function phoneMismatch(
  business: OwnBusiness,
  pages: PageWithDetails[],
): LocalBusinessFinding[] {
  const { nodes } = business;
  const places = groupByPlace(nodes).length;
  const known = groupSame(
    nodes.flatMap((node) => [...node.phones, ...node.otherPhones]),
    samePhone,
  ).map(([first]) => first!);
  const conflicting = nodes.filter((node) =>
    nodes.some(
      (other) =>
        node.phones.length > 0 &&
        other.phones.length > 0 &&
        aboutOnePlace(node, other, places) &&
        !node.phones.some((phone) =>
          [...other.phones, ...other.otherPhones].some((entry) => samePhone(phone, entry)),
        ) &&
        !other.phones.some((phone) =>
          node.otherPhones.some((entry) => samePhone(phone, entry)),
        ),
    ),
  );
  const shown = pages.map((page) => ({
    page: page.finalUrl,
    values: page.business.phones ?? [],
  }));
  const reference =
    known.length > 0
      ? known
      : mostCommon(shown.flatMap(({ values }) => values.map(({ value }) => value)), samePhone);
  // A toll-free and a local number are two lines, so each is compared with its kind.
  const comparable = shown.map(({ page, values }) => ({
    page,
    values: values.filter(({ value }) =>
      reference.some((other) => isTollFree(other) === isTollFree(value)),
    ),
  }));
  const differing = differingOnPages(reference, comparable, samePhone);
  if (conflicting.length === 0 && differing.length === 0) {
    return [];
  }
  const marked = (conflicting.length > 0 ? conflicting : nodes).flatMap((node) =>
    node.phones.slice(0, 1).flatMap((value) => markedUp(node, value)),
  );
  const usual = shown.flatMap(({ page, values }) =>
    values
      .filter(({ value }) => reference.some((other) => samePhone(other, value)))
      .map(({ value, region }) => ({ value, page, where: region })),
  );
  return mismatch(business, 'phone', [...marked, ...usual, ...differing], samePhone, String);
}

function showAddress(address: PostalParts): string {
  return [address.street, address.locality, address.postal].filter(Boolean).join(', ');
}

function addressMismatch(
  business: OwnBusiness,
  pages: PageWithDetails[],
): LocalBusinessFinding[] {
  const marked = business.nodes.filter((node) => node.address);
  // Nodes that name the same page of their own, or none, speak about one place.
  const conflicting = marked.filter((node) =>
    marked.some(
      (other) =>
        node.page !== other.page &&
        (node.node.url ?? '') === (other.node.url ?? '') &&
        !sameAddress(node.address!, other.address!),
    ),
  );
  const places = groupByPlace(marked).length;
  const shown = pages.map((page) => ({
    page: page.finalUrl,
    values: (page.business.addresses ?? []).map(({ region, ...value }) => ({
      value: value as PostalParts,
      region,
    })),
  }));
  const reference =
    marked.length > 0
      ? marked.map((node) => node.address!)
      : mostCommon(shown.flatMap(({ values }) => values.map(({ value }) => value)), sameAddress);
  const differing = differingOnPages(reference, shown, sameAddress);
  const conflict = places === 2 ? conflicting : [];
  if (conflict.length === 0 && differing.length === 0) {
    return [];
  }
  const known = marked.flatMap((node) => markedUp(node, node.address!));
  const usual =
    marked.length > 0
      ? []
      : shown.flatMap(({ page, values }) =>
          values
            .filter(({ value }) => reference.some((other) => sameAddress(other, value)))
            .map(({ value, region }) => ({ value, page, where: region })),
        );
  return mismatch(business, 'address', [...known, ...usual, ...differing], sameAddress, showAddress);
}

function nameMismatch(
  business: OwnBusiness,
  pages: PageWithDetails[],
): LocalBusinessFinding[] {
  const known = business.nodes.flatMap((node) => node.names);
  const langs = new Map(pages.map((page) => [page.finalUrl, page.business.lang]));
  const lang = langs.get(business.url);
  // A business may have a name per language and per place, and a numbered company.
  const isComparable = (value: string, page: string): boolean =>
    !/^\d{4}-?\d{2}/.test(value) && (langs.get(page) ?? lang) === (lang ?? langs.get(page));
  const main = business.nodes.find((node) => node.isLocal && node.address);
  const sightings: Sighting<string>[] = business.nodes
    .filter(
      (node) => !node.address || !main || sameAddress(node.address, main.address!),
    )
    .flatMap((node) => node.names.slice(0, 1).flatMap((value) => markedUp(node, value)))
    .filter(({ value, page }) => isComparable(value, page));
  for (const page of pages) {
    const value = page.business.siteName;
    if (value && isComparable(value, page.finalUrl) && !known.some((name) => sameName(name, value))) {
      sightings.push({ value, page: page.finalUrl, where: 'og:site_name' });
    }
  }
  // Another name the business lists for itself is not a difference.
  const isAlias = (a: string, b: string): boolean =>
    sameName(a, b) ||
    business.nodes.some(
      ({ names }) =>
        names.some((name) => sameName(name, a)) && names.some((name) => sameName(name, b)),
    );
  return mismatch(business, 'name', sightings, isAlias, String);
}

function profileLink(
  business: OwnBusiness,
  pages: PageWithDetails[],
): LocalBusinessFinding[] {
  const linked =
    pages.some((page) => page.business.googleLinks?.some(isBusinessProfileLink)) ||
    business.nodes.some(({ node }) =>
      [node.hasMap, node.sameAs, node.map, node.maps]
        .flatMap(list)
        .some(
          (value) =>
            isBusinessProfileLink(
              String((value as { url?: unknown } | null)?.url ?? value),
            ),
        ),
    );
  if (linked) {
    return [];
  }
  return [
    {
      category: 'google-business-profile-link',
      severity: 'low',
      url: business.url,
      evidence: {
        summary: 'Recommended, not required: link to the business\'s own Google Business Profile. No page does.',
        required: false,
        next: 'Ask the owner for the link: open the profile on Google Maps, choose Share, then copy the link. Never guess it.',
      },
      detail: 'missing',
    },
  ];
}

function selfServingReviews(business: OwnBusiness): LocalBusinessFinding[] {
  const marked = [
    ...business.nodes.flatMap(({ pages, node }) =>
      ['aggregateRating', 'review', 'reviews']
        .filter((key) => hasValue(node[key]))
        .flatMap((property) =>
          pages.map((page) => ({ page, type: typeIn(node), property })),
        ),
    ),
    ...business.reviews.map(({ page, node, about }) => ({
      page,
      type: typeIn(about),
      property: `${typesOf(node)[0] ?? 'Review'} with itemReviewed`,
    })),
  ];
  if (marked.length === 0) {
    return [];
  }
  const pages = [...new Set(marked.map((entry) => entry.page))];
  return [
    {
      category: 'self-serving-reviews',
      severity: 'medium',
      url: business.url,
      evidence: {
        summary:
          'The business marks up reviews about itself. Google shows no review stars for a LocalBusiness or Organization that does this on its own site.',
        properties: [...new Set(marked.map((entry) => `${entry.type}: ${entry.property}`))],
        pages: pages.slice(0, MAX_PAGES_SHOWN),
        pageCount: pages.length,
        next: 'Remove this markup. The reviews may stay visible as text.',
      },
      detail: 'own-reviews',
    },
  ];
}

function typeIn(node: Record<string, unknown>): string {
  return typesOf(node).find(isOrganizationType) ?? 'Organization';
}

/** Findings about the site's own local business. A site without one gets none. */
export function checkLocalBusiness(pages: PageFacts[]): LocalBusinessFinding[] {
  // Two addresses can lead to one page.
  const live = [
    ...new Map(
      pages.filter((page) => page.status === 200).map((page) => [page.finalUrl, page]),
    ).values(),
  ];
  const business = findOwnBusiness(live);
  if (!business) {
    return [];
  }
  const shown = live.filter((page): page is PageWithDetails => Boolean(page.business));
  return [
    ...recommendedDetails(business, shown),
    ...nameMismatch(business, shown),
    ...addressMismatch(business, shown),
    ...phoneMismatch(business, shown),
    ...profileLink(business, shown),
    ...selfServingReviews(business),
  ];
}
