import type { CheerioAPI } from 'cheerio';
import type { LeadActionFact, LeadActionGroup, LeadActionType } from './types';

export const MAX_PAGES_PER_ACTION = 20;

/** Inputs a visitor does not write in. A browser reads a type it does not know as text. */
const NOT_WRITTEN = new Set([
  'hidden',
  'submit',
  'button',
  'reset',
  'image',
  'checkbox',
  'radio',
  'file',
  'range',
  'color',
]);
/** Fields that say nothing about the visitor: shop filters, amounts, coupons and codes. */
const NOT_A_LEAD_FIELD =
  /^(quantity|qty|(min|max)_?price|(coupon|promo|discount)([_-]?code)?|otp|(verification|one[_-]?time)[_-]?code)$/i;
const SEARCH_FIELD_NAMES = new Set(['q', 's', 'k', 'keys', 'query', 'keyword', 'keywords']);

/** Comment forms and password resets, by the names common site builders use. */
const COMMENT_FORM = /(^|\s)comment-?form(\s|$)|wp-comments-post/i;
const PASSWORD_RESET =
  /(lost|forgot|reset|retrieve)[-_ ]?(your[-_ ]?)?pass|(^|\s)user-pass(\s|$)/i;

type Selection = ReturnType<CheerioAPI>;

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** The part after `tel:` or `mailto:`, without `?subject=…` or `;ext=…`. */
function linkAddress(href: string): string {
  return decode(href.slice(href.indexOf(':') + 1).split(/[?;]/)[0] ?? '').trim();
}

function phoneTarget(href: string): string {
  return linkAddress(href).replace(/[^\d+*#a-z]/gi, '');
}

function emailTarget(href: string): string {
  return linkAddress(href).toLowerCase();
}

const CLOUDFLARE_EMAIL = /\/cdn-cgi\/l\/email-protection#([0-9a-f]{4,})$/i;

/** Cloudflare hides `mailto:` links: the first byte is the key for the rest. */
function cloudflareEmail(hex: string): string {
  const bytes = Buffer.from(hex, 'hex');
  const key = bytes[0] ?? 0;
  return Buffer.from(bytes.subarray(1).map((byte) => byte ^ key)).toString('utf8');
}

function fieldType($: CheerioAPI, el: Parameters<CheerioAPI>[0]): string {
  const node = $(el);
  return node.is('textarea')
    ? 'text'
    : (node.attr('type') || 'text').trim().toLowerCase();
}

/** A form asks for a lead when a visitor writes in it and it is not one of the usual others. */
function isLeadForm($: CheerioAPI, form: Selection): boolean {
  if (form.closest('[role="search" i], search').length > 0) {
    return false;
  }
  const described = ['id', 'name', 'class', 'action']
    .map((key) => form.attr(key) ?? '')
    .join(' ');
  if (COMMENT_FORM.test(described) || PASSWORD_RESET.test(described)) {
    return false;
  }

  const written = form
    .find('input, textarea')
    .toArray()
    .filter(
      (el) =>
        !NOT_WRITTEN.has(fieldType($, el)) &&
        !NOT_A_LEAD_FIELD.test($(el).attr('name')?.trim() ?? ''),
    );
  if (written.length === 0) {
    return false;
  }

  const passwords = written.filter((el) => fieldType($, el) === 'password');
  if (passwords.length === 1 && written.length <= 2) {
    return false;
  }

  const only = written.length === 1 ? $(written[0]!) : undefined;
  if (only && !['email', 'tel'].includes(fieldType($, written[0]!))) {
    const name = (only.attr('name') ?? '').trim().toLowerCase();
    const label = ['type', 'name', 'id', 'placeholder', 'aria-label']
      .map((key) => only.attr(key))
      .join(' ');
    if (SEARCH_FIELD_NAMES.has(name) || /(^|[^a-z])search/i.test(label)) {
      return false;
    }
  }
  return true;
}

function formTarget(form: Selection, pageUrl: URL): string {
  const label =
    form.attr('id')?.trim() ||
    form.attr('name')?.trim() ||
    form.attr('aria-label')?.trim();
  if (label) {
    return label.slice(0, 80);
  }
  const action = form.attr('action')?.trim();
  if (action) {
    try {
      const url = new URL(action, pageUrl);
      if (url.host !== pageUrl.host) {
        return `${url.host}${url.pathname}`;
      }
      // A form that posts to its own page would get another name on every page.
      if (url.pathname !== pageUrl.pathname) {
        return url.pathname;
      }
    } catch {
      // Not an address: fall through to the generic name.
    }
  }
  return 'unnamed form';
}

export function findLeadActions($: CheerioAPI, pageUrl: URL): LeadActionFact[] {
  const found = new Map<string, LeadActionFact>();
  const add = (type: LeadActionType, target: string): void => {
    if (target) {
      found.set(`${type}|${target}`, { type, target });
    }
  };

  $('a[href], area[href]').each((_, el) => {
    const href = $(el).attr('href')?.trim() ?? '';
    if (/^tel:/i.test(href)) {
      add('phone', phoneTarget(href));
    } else if (/^mailto:/i.test(href)) {
      add('email', emailTarget(href));
    } else {
      const hidden = CLOUDFLARE_EMAIL.exec(href)?.[1];
      if (hidden) {
        add('email', emailTarget(`mailto:${cloudflareEmail(hidden)}`));
      }
    }
  });

  $('form').each((_, el) => {
    const form = $(el);
    if (isLeadForm($, form)) {
      add('form', formTarget(form, pageUrl));
    }
  });

  return [...found.values()];
}

export interface PageWithLeadActions {
  finalUrl: string;
  status: number;
  /** Missing on pages stored before the crawl looked for lead actions. */
  leadActions?: LeadActionFact[];
}

/** The site or its firewall failed; a page that is gone (404) was read. */
export function isUnreadable(status: number): boolean {
  return status >= 500 || status === 403 || status === 429;
}

/**
 * One entry per action with the pages that carry it, most pages first.
 * `null` when no readable page has been looked at, which is not the same as none.
 */
export function groupLeadActions(
  pages: PageWithLeadActions[],
): LeadActionGroup[] | null {
  const readable = pages.filter(
    (page) => page.status === 200 && Array.isArray(page.leadActions),
  );
  if (readable.length === 0) {
    return null;
  }

  const groups = new Map<string, LeadActionFact & { urls: Set<string> }>();
  for (const page of readable) {
    for (const action of page.leadActions ?? []) {
      const key = `${action.type}|${action.target}`;
      const group = groups.get(key) ?? { ...action, urls: new Set<string>() };
      group.urls.add(page.finalUrl);
      groups.set(key, group);
    }
  }

  return [...groups.values()]
    .map(({ type, target, urls }) => ({
      type,
      target,
      pageCount: urls.size,
      pages: [...urls].sort().slice(0, MAX_PAGES_PER_ACTION),
    }))
    .sort(
      (a, b) =>
        b.pageCount - a.pageCount ||
        a.type.localeCompare(b.type) ||
        a.target.localeCompare(b.target),
    );
}
