import { parseHtmlPage } from '../crawl/parse-html';
import { groupLeadActions, MAX_PAGES_PER_ACTION } from './lead-actions';
import type { LeadActionFact } from './types';

function actionsIn(body: string): LeadActionFact[] | undefined {
  return parseHtmlPage({
    url: 'https://example.com/contact',
    finalUrl: 'https://example.com/contact',
    status: 200,
    redirectChain: ['https://example.com/contact'],
    headers: {},
    html: `<html><head><title>T</title></head><body>${body}</body></html>`,
    originHost: 'example.com',
    fetchedAt: '2026-12-10T00:00:00.000Z',
    renderedInChrome: false,
  }).leadActions;
}

const form = (inner: string, attrs = 'id="f"'): string =>
  `<form ${attrs}>${inner}<button type="submit">Go</button></form>`;

describe('lead actions on a page', () => {
  it('finds phone links, email links and forms', () => {
    expect(
      actionsIn(
        `<a href="tel:+15550100">Call</a><a href="mailto:hi@example.com">Mail</a>${form('<input name="email"><textarea name="message"></textarea>', 'id="contact"')}`,
      ),
    ).toEqual([
      { type: 'phone', target: '+15550100' },
      { type: 'email', target: 'hi@example.com' },
      { type: 'form', target: 'contact' },
    ]);
  });

  it('reads one number or address written in several ways as one action', () => {
    expect(
      actionsIn(
        '<a href="TEL:+1 (555) 0100">a</a><a href="tel:+1-555-0100">b</a><a href="tel:+1%20555%200100;ext=5">c</a>' +
          '<a href="MailTo:Hi@Example.com?subject=Quote">d</a><a href="mailto:hi@example.com">e</a>',
      ),
    ).toEqual([
      { type: 'phone', target: '+15550100' },
      { type: 'email', target: 'hi@example.com' },
    ]);
  });

  it('finds links written in capitals', () => {
    expect(
      actionsIn('<a href="TEL:1">a</a><a href="MAILTO:a@example.com">b</a>'),
    ).toEqual([
      { type: 'phone', target: '1' },
      { type: 'email', target: 'a@example.com' },
    ]);
  });

  it('reads an email link that Cloudflare hides', () => {
    const key = 0x5a;
    const hex = [key, ...Buffer.from('Hi@example.com?subject=Hey').map((b) => b ^ key)]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    expect(
      actionsIn(
        `<a href="/cdn-cgi/l/email-protection#${hex}">Mail</a><a href="/cdn-cgi/l/email-protection">x</a>`,
      ),
    ).toEqual([{ type: 'email', target: 'hi@example.com' }]);
  });

  it('leaves out ordinary links and links with no number or address', () => {
    expect(
      actionsIn(
        '<a href="/tel:page">x</a><a href="https://example.com/mailto:a">y</a><a href="tel:">z</a><a href="mailto:?subject=Share">s</a><a>n</a>',
      ),
    ).toEqual([]);
  });

  it('keeps a link whose address is badly encoded', () => {
    expect(actionsIn('<a href="mailto:a%ZZ@example.com">x</a>')).toEqual([
      { type: 'email', target: 'a%zz@example.com' },
    ]);
  });

  it.each([
    ['role="search"', form('<input name="term"><input name="place">', 'role="search"')],
    ['a <search> element', `<search>${form('<input name="term"><input name="place">')}</search>`],
    ['a search field', form('<input type="search" name="term">')],
    ['a field named q', form('<input name="q"><input type="hidden" name="lang">')],
    ['a sign-in', form('<input name="user"><input type="password" name="pass"><input type="checkbox" name="remember">')],
    ['a search box inside a marked block', `<div role="Search">${form('<input name="where">')}</div>`],
    ['a field labelled search', form('<input name="x" placeholder="Search the site">')],
    ['a Drupal search', form('<input type="text" name="keys">')],
    ['a comment form', form('<textarea name="comment"></textarea><input name="email">', 'id="commentform"')],
    ['a comment form without an id', form('<textarea name="c"></textarea><input name="email">', 'action="/wp-comments-post.php"')],
    ['a lost password form', form('<input name="user_login">', 'id="lostpasswordform"')],
    ['a shop price filter', form('<input name="min_price"><input name="max_price">')],
    ['add to cart with a text field', form('<input type="text" name="quantity">')],
    ['a sign-in with a code', form('<input name="user"><input type="password" name="p"><input name="otp">')],
    ['a site search', form('<input name="site_search">')],
    ['a coupon box', form('<input name="coupon_code"><input type="number" name="qty">', 'class="cart"')],
    ['a poll', form('<input type="radio" name="vote"><input type="radio" name="vote">')],
    ['a sort drop-down', form('<select name="orderby"></select>')],
    ['add to cart', form('<input type="number" name="quantity">')],
    ['a cookie choice', form('<input type="checkbox" name="stats"><input type="checkbox" name="ads">')],
    ['a form with nothing to fill in', form('<input type="hidden" name="id"><input type="submit">')],
  ])('leaves out %s', (_name, html) => {
    expect(actionsIn(html)).toEqual([]);
  });

  it.each([
    ['a one-field newsletter form', form('<input type="email" name="email">')],
    ['a registration', form('<input name="name"><input name="email"><input type="password" name="p">')],
    ['a registration that repeats the password', form('<input type="password" name="p"><input type="password" name="p2">')],
    ['a booking with an optional coupon', form('<input name="name"><input name="email"><input name="coupon_code">')],
    ['a newsletter for a coupon', form('<input type="email" name="email">', 'id="f" class="coupon-popup"')],
    ['a newsletter about research', form('<input name="mail" placeholder="Get our research">')],
    ['a newsletter whose email field mentions search', form('<input type="email" name="email" placeholder="Search tips by email">')],
    ['a callback that mentions search', form('<input type="tel" name="p" placeholder="Search no more, we call you">')],
    ['a quote by postcode', form('<input type="number" name="zip">')],
    ['a field of an unknown type', form('<input type="phone" name="phone">')],
    ['a contact form named after comments', form('<input name="email">', 'id="f" class="contact-comment-form"')],
    ['a request that starts with a search field', form('<input name="search_for"><input name="email">')],
    ['an order request by size', form('<input type="number" name="estimated_quantity">')],
    ['a booking by date', form('<select name="service"></select><input type="date" name="day">')],
    ['a field with an empty type', form('<input type="" name="phone">')],
    ['a message box only', form('<textarea name="message"></textarea>')],
    ['a comments box on a contact form', form('<input name="email"><textarea name="comments"></textarea>')],
    ['a contact form with a field named search', form('<input name="email"><input name="search">')],
  ])('keeps %s', (_name, html) => {
    expect(actionsIn(html)).toEqual([{ type: 'form', target: 'f' }]);
  });

  it.each([
    ['name="quote"', 'quote'],
    ['aria-label="Ask us"', 'Ask us'],
    ['action="/send?x=1"', '/send'],
    ['action="https://forms.example.net/abc"', 'forms.example.net/abc'],
    ['action="https://["', 'unnamed form'],
    ['action="/contact#wpcf7-f12" class="wpcf7-form"', 'unnamed form'],
    ['', 'unnamed form'],
  ])('names a form with %s', (attrs, target) => {
    expect(actionsIn(form('<input name="email">', attrs))).toEqual([
      { type: 'form', target },
    ]);
  });
});

describe('lead actions over the site', () => {
  const phone: LeadActionFact = { type: 'phone', target: '1' };
  const email: LeadActionFact = { type: 'email', target: 'a@b.c' };
  const page = (path: string, leadActions?: LeadActionFact[], status = 200) => ({
    finalUrl: `https://example.com${path}`,
    status,
    leadActions,
  });

  it('lists every page that carries an action, most used first', () => {
    expect(
      groupLeadActions([
        page('/b', [phone]),
        page('/a', [email, phone]),
        page('/a', [phone]),
      ]),
    ).toEqual([
      {
        ...phone,
        pageCount: 2,
        pages: ['https://example.com/a', 'https://example.com/b'],
      },
      { ...email, pageCount: 1, pages: ['https://example.com/a'] },
    ]);
  });

  it('says when it does not list every page', () => {
    const [group] = groupLeadActions(
      Array.from({ length: MAX_PAGES_PER_ACTION + 1 }, (_, i) =>
        page(`/${i}`, [phone]),
      ),
    )!;
    expect(group!.pages).toHaveLength(MAX_PAGES_PER_ACTION);
    expect(group!.pageCount).toBe(MAX_PAGES_PER_ACTION + 1);
  });

  it('tells "none found" apart from "not looked at"', () => {
    expect(groupLeadActions([page('/', [])])).toEqual([]);
    expect(groupLeadActions([])).toBeNull();
    expect(groupLeadActions([page('/', undefined)])).toBeNull();
    expect(groupLeadActions([page('/', [phone], 500)])).toBeNull();
  });
});
