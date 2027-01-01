import * as cheerio from 'cheerio';

export type BlockRole = 'heading' | 'testimonial' | 'project' | 'faq' | 'text';

export interface PageBlock {
  role: BlockRole;
  text: string;
  /** Nearest heading above the block. */
  heading: string;
}

export interface PagePhoto {
  alt: string;
  src: string;
  heading: string;
}

export interface StructuredProof {
  /** `other` is any text that search engines read and that is no proof by itself. */
  kind: 'testimonial' | 'faq' | 'price' | 'rating' | 'other';
  text: string;
}

export interface PageBlocks {
  title: string;
  /** For search results and for shared links. */
  descriptions: string[];
  /** Tooltips and names for screen readers. */
  labels: string[];
  h1: string;
  blocks: PageBlock[];
  photos: PagePhoto[];
  structured: StructuredProof[];
}

interface HtmlNode {
  type: string;
  name?: string;
  data?: string;
  attribs?: Record<string, string>;
  children?: HtmlNode[];
}

const INLINE_TAGS = new Set([
  'a', 'abbr', 'b', 'bdi', 'bdo', 'cite', 'code', 'data', 'dfn', 'em', 'font',
  'i', 'img', 'ins', 'kbd', 'label', 'mark', 'q', 's', 'small', 'span',
  'strong', 'sub', 'sup', 'time', 'u', 'var', 'wbr',
]);
/** Cells of one row belong together: a price means nothing without its label. */
const SPACED_TAGS = new Set(['td', 'th', 'br']);
const SKIPPED_TAGS = new Set(['script', 'style', 'noscript', 'svg', 'head', 'title']);

/** Deeper markup is read as plain text, so a broken page cannot exhaust the stack. */
const MAX_DEPTH = 300;

const TESTIMONIAL_CLASS = /(^|[\s_-])(testimonials?|reviews?)([\s_-]|$)/i;
const PROJECT_CLASS = /(^|[\s_-])(projects?|portfolio|case-?stud(y|ies))([\s_-]|$)/i;

function roleOf(node: HtmlNode, inherited: BlockRole): BlockRole {
  const className = node.attribs?.class ?? '';
  if (
    node.name === 'blockquote' ||
    node.attribs?.itemprop === 'reviewBody' ||
    TESTIMONIAL_CLASS.test(className)
  ) {
    return 'testimonial';
  }
  if (PROJECT_CLASS.test(className)) {
    return 'project';
  }
  if (node.name === 'details') {
    return 'faq';
  }
  return inherited;
}

function flatText(node: HtmlNode): string {
  const parts: string[] = [];
  const stack = [node];
  while (stack.length > 0) {
    const next = stack.pop()!;
    if (next.type === 'text') {
      parts.push(next.data ?? '');
    } else if (!SKIPPED_TAGS.has(next.name ?? '')) {
      stack.push(...[...(next.children ?? [])].reverse());
    }
  }
  return parts.join(' ');
}

/** Read above, or facts about the file and the contact details that need no proof. */
const PLAIN_FIELD =
  /^(?:@.*|.*(?:url|image|logo)|reviewbody|text|name|price.*|ratingvalue|reviewcount|ratingcount|bestrating|worstrating|telephone|faxnumber|email|postalcode|streetaddress|date.*|sku|gtin.*|mpn|width|height|position|latitude|longitude|duration|opens|closes|inlanguage|sameas|valid.*|availability)$/i;

function structuredProof(value: unknown, out: StructuredProof[]): void {
  if (Array.isArray(value)) {
    value.forEach((entry) => structuredProof(entry, out));
    return;
  }
  if (!value || typeof value !== 'object') {
    return;
  }
  const row = value as Record<string, unknown>;
  if (typeof row.reviewBody === 'string') {
    out.push({ kind: 'testimonial', text: row.reviewBody });
  }
  const answer = row.acceptedAnswer as { text?: unknown } | undefined;
  if (typeof row.name === 'string' && typeof answer?.text === 'string') {
    const answerText = cheerio.load(answer.text).text();
    out.push({ kind: 'faq', text: `${row.name} ${answerText}` });
  }
  const rating = row.aggregateRating as Record<string, unknown> | undefined;
  if (rating?.ratingValue !== undefined) {
    const count = rating.reviewCount ?? rating.ratingCount;
    out.push({
      kind: 'rating',
      text: `Rated ${String(rating.ratingValue)}${count === undefined ? '' : ` from ${String(count)} reviews`}`,
    });
  }
  const offer = row.offers as Record<string, unknown> | undefined;
  if (typeof row.name === 'string' && offer?.price !== undefined) {
    out.push({
      kind: 'price',
      text: `${row.name}: ${String(offer.price)} ${String(offer.priceCurrency ?? '')}`.trim(),
    });
  }
  for (const [key, child] of Object.entries(row)) {
    for (const entry of Array.isArray(child) ? child : [child]) {
      const isText = typeof entry === 'string' && !/^https?:/.test(entry);
      if ((isText || typeof entry === 'number') && !PLAIN_FIELD.test(key)) {
        // "award" and "foundingDate" say what the value means.
        const text = /\s/.test(String(entry)) && key !== 'award' ? entry : `${key}: ${entry}`;
        out.push({ kind: 'other', text: String(text) });
      }
    }
    structuredProof(child, out);
  }
}

/** Split a page source into the blocks of text a reader sees. */
export function readPageBlocks(source: string): PageBlocks {
  // A single-file component keeps its markup in <template>, which parsers set aside.
  const $ = cheerio.load(source.replace(/<\/?template\b[^>]{0,2000}>/gi, ''));
  const blocks: PageBlock[] = [];
  const photos: PagePhoto[] = [];
  const labels: string[] = [];
  let heading = '';
  let buffer = '';

  const flush = (role: BlockRole): void => {
    const text = buffer.replace(/\s+/g, ' ').trim();
    buffer = '';
    // Unresolved template expressions are code, not something the site says.
    if (!text || text.includes('{{')) {
      return;
    }
    if (role === 'heading') {
      heading = text;
    }
    blocks.push({ role, text, heading });
  };

  const walk = (node: HtmlNode, role: BlockRole, depth: number): void => {
    if (node.type === 'text') {
      buffer += node.data ?? '';
      return;
    }
    const name = node.name ?? '';
    if (node.type === 'comment' || SKIPPED_TAGS.has(name)) {
      return;
    }
    for (const label of [node.attribs?.title, node.attribs?.['aria-label']]) {
      if (label?.trim()) {
        labels.push(label.trim());
      }
    }
    if (name === 'img') {
      const alt = (node.attribs?.alt ?? '').trim();
      if (alt) {
        photos.push({ alt, src: node.attribs?.src ?? '', heading });
      }
      return;
    }
    if (depth > MAX_DEPTH) {
      buffer += ` ${flatText(node)} `;
      return;
    }
    const spaced = SPACED_TAGS.has(name);
    const breaks = !INLINE_TAGS.has(name) && !spaced;
    const isHeading = /^h[1-6]$/.test(name) || name === 'summary';
    const ownRole = isHeading ? 'heading' : roleOf(node, role);
    const headingBefore = heading;
    if (breaks) {
      flush(role);
    }
    buffer += name === 'q' ? '“' : '';
    for (const child of node.children ?? []) {
      walk(child, ownRole, depth + 1);
    }
    buffer += name === 'q' ? '”' : '';
    if (breaks) {
      flush(ownRole);
    }
    if (name === 'details') {
      // Its question is the heading of its answer only.
      heading = headingBefore;
    }
    if (spaced) {
      buffer += ' ';
    }
  };

  const root = $.root()[0] as unknown as HtmlNode;
  walk(root, 'text', 0);

  const structured: StructuredProof[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      structuredProof(JSON.parse($(el).text()) as unknown, structured);
    } catch {
      // Invalid JSON-LD is reported by the crawl, and proves nothing here.
    }
  });

  return {
    title: $('title').first().text().trim(),
    descriptions: $('meta')
      .toArray()
      .filter((el) =>
        /^(?:(?:og|twitter):)?(?:description|title)$/i.test(
          $(el).attr('name') ?? $(el).attr('property') ?? '',
        ),
      )
      .map((el) => $(el).attr('content')?.trim() ?? ''),
    labels,
    h1: $('h1').first().text().replace(/\s+/g, ' ').trim(),
    blocks,
    photos,
    structured,
  };
}
