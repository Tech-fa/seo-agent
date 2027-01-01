import type { PageFacts } from '../crawl/types';
import {
  addressesInText,
  sameAddress,
  sameName,
  samePhone,
  type PostalParts,
} from './normalize';
import { isLocalBusinessType, isOrganizationType, typesOf } from './schema-types';

export type JsonLdNode = Record<string, unknown>;

/** One JSON-LD block about a business, with the page it is on. */
export interface BusinessNode {
  /** The first page it is on, and all of them. */
  page: string;
  pages: string[];
  node: JsonLdNode;
  isLocal: boolean;
  names: string[];
  /** Numbers in `telephone`; `otherPhones` holds fax and contact points. */
  phones: string[];
  otherPhones: string[];
  address?: PostalParts;
}

export interface ReviewNode {
  page: string;
  node: JsonLdNode;
  /** The `itemReviewed` value. */
  about: JsonLdNode;
}

export interface OwnBusiness {
  /** The page to report site-wide findings on. */
  url: string;
  name: string;
  nodes: BusinessNode[];
  /** Separate reviews whose subject is this business. */
  reviews: ReviewNode[];
}

const MAX_DISTINCT_NODES = 300;

/** Below these keys stand other organizations, or parts with details of their own. */
const OTHER_PARTIES = new Set([
  'department',
  'subOrganization',
  'parentOrganization',
  'branchOf',
  'memberOf',
  'member',
  'affiliation',
  'sponsor',
  'funder',
  'alumniOf',
  'worksFor',
  'containedInPlace',
  'containsPlace',
  'review',
  'reviews',
  'itemReviewed',
]);

export function list(value: unknown): unknown[] {
  if (value === undefined || value === null) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}

function isNode(value: unknown): value is JsonLdNode {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function strings(value: unknown): string[] {
  return list(value)
    .filter((entry) => typeof entry === 'string' || typeof entry === 'number')
    .map((entry) => String(entry).trim())
    .filter((entry) => entry !== '');
}

function readAddress(node: JsonLdNode): PostalParts | undefined {
  const place = list(node.location).find(isNode);
  const address = list(node.address ?? place?.address)[0];
  if (typeof address === 'string' && address.trim() !== '') {
    return addressesInText(address)[0] ?? { street: address.trim() };
  }
  if (!isNode(address)) {
    return undefined;
  }
  const parts = {
    street: strings(address.streetAddress).join(' '),
    postal: strings(address.postalCode)[0],
    locality: strings(address.addressLocality)[0],
  };
  const known = Object.entries(parts).filter(([, value]) => value);
  return known.length > 0 ? Object.fromEntries(known) : undefined;
}

function toBusinessNode(page: string, node: JsonLdNode, isLocal: boolean): BusinessNode {
  return {
    page,
    pages: [page],
    node,
    isLocal,
    names: [node.name, node.alternateName, node.legalName].flatMap(strings),
    phones: strings(node.telephone),
    otherPhones: [
      ...strings(node.faxNumber),
      ...list(node.contactPoint)
        .filter(isNode)
        .flatMap((point) => [...strings(point.telephone), ...strings(point.faxNumber)]),
    ],
    address: readAddress(node),
  };
}

function hostOf(url: string): string {
  return URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, '') : '';
}

/** A node whose `url` is on another site describes another business. */
function isElsewhere(node: JsonLdNode, page: string): boolean {
  const url = strings(node.url)[0] ?? '';
  return hostOf(url) !== '' && hostOf(url) !== hostOf(page);
}

function readPage(page: PageFacts): { nodes: BusinessNode[]; reviews: ReviewNode[] } {
  const nodes: BusinessNode[] = [];
  const reviews: ReviewNode[] = [];
  const visit = (value: unknown, depth: number, own: boolean): void => {
    if (depth > 12) {
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((entry) => visit(entry, depth + 1, own));
      return;
    }
    if (!isNode(value)) {
      return;
    }
    const types = typesOf(value);
    if (own && types.some(isOrganizationType) && !isElsewhere(value, page.finalUrl)) {
      nodes.push(
        toBusinessNode(page.finalUrl, value, types.some(isLocalBusinessType)),
      );
    }
    for (const about of list(value.itemReviewed).filter(isNode)) {
      reviews.push({ page: page.finalUrl, node: value, about });
    }
    for (const [key, child] of Object.entries(value)) {
      visit(child, depth + 1, own && !OTHER_PARTIES.has(key));
    }
  };
  page.jsonLd.forEach((block) => visit(block.parsed, 0, true));
  return { nodes, reviews };
}

/** A site with more unrelated businesses than this is a directory. */
const MAX_OTHERS = 3;

/** Many sites repeat one block on every page; it is compared once. */
function distinctNodes(nodes: BusinessNode[]): BusinessNode[] {
  const distinct = new Map<string, BusinessNode>();
  for (const node of nodes) {
    const key = JSON.stringify(node.node);
    const first = distinct.get(key);
    if (first) {
      first.pages.push(node.page);
    } else if (distinct.size < MAX_DISTINCT_NODES) {
      distinct.set(key, node);
    }
  }
  return [...distinct.values()];
}

/** True when two nodes share a name, phone number or full address. */
function isRelated(a: BusinessNode, b: BusinessNode): boolean {
  const id = a.node['@id'];
  return (
    (typeof id === 'string' && id === b.node['@id'] && a.page === b.page) ||
    a.names.some((x) => b.names.some((y) => sameName(x, y))) ||
    a.phones.some((x) => b.phones.some((y) => samePhone(x, y))) ||
    Boolean(
      a.address?.street &&
        b.address?.street &&
        (a.address.postal || a.address.locality) &&
        (b.address.postal || b.address.locality) &&
        sameAddress(a.address, b.address),
    )
  );
}

function groupRelated(nodes: BusinessNode[]): BusinessNode[][] {
  let groups: BusinessNode[][] = [];
  for (const node of nodes) {
    const joined = groups.filter((group) => group.some((other) => isRelated(node, other)));
    groups = [
      ...groups.filter((group) => !joined.includes(group)),
      [...joined.flat(), node],
    ];
  }
  return groups;
}

export function isHomePage(url: string): boolean {
  return /^\/([a-z]{2}(-[a-z]{2})?\/?)?$/i.test(new URL(url).pathname);
}

/**
 * The local business this site belongs to, or null when it marks up none, or
 * several unrelated ones, as a directory does.
 */
export function findOwnBusiness(pages: PageFacts[]): OwnBusiness | null {
  const read = pages.map(readPage);
  const groups = groupRelated(distinctNodes(read.flatMap((page) => page.nodes))).filter(
    (group) => group.some((node) => node.isLocal),
  );
  const atHome = groups.filter((group) => group.some((node) => isHomePage(node.page)));
  const candidates = atHome.length > 0 ? atHome : groups;
  const nodes = candidates[0];
  if (!nodes || candidates.length > 1 || groups.length > MAX_OTHERS) {
    return null;
  }

  const main = nodes.find((node) => node.isLocal && isHomePage(node.page))
    ?? nodes.find((node) => node.isLocal)!;
  const reviews = read
    .flatMap((page) => page.reviews)
    .filter(({ page, about }) => {
      const id = about['@id'];
      const names = strings(about.name);
      return (
        !isElsewhere(about, page) &&
        nodes.some(
          (own) =>
            (typeof id === 'string' && id === own.node['@id']) ||
            (typesOf(about).some(isOrganizationType) &&
              names.some((name) => own.names.some((other) => sameName(name, other)))),
        )
      );
    });
  return { url: main.page, name: main.names[0] ?? '', nodes, reviews };
}
