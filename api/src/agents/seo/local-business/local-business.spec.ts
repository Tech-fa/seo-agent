import { computeFindings } from '../crawl/findings';
import { parseHtmlPage } from '../crawl/parse-html';
import { validateJsonLdParsed } from '../crawl/schema-rules';
import type { FindingCategory, SeoFindingDocument } from '../crawl/types';
import { buildOnpageReview } from '../onpage/evidence';
import { checkLocalBusiness } from './checks';

const HOST = 'https://acme.example';
const LOCAL_CATEGORIES: FindingCategory[] = [
  'recommended-business-details',
  'business-details-mismatch',
  'google-business-profile-link',
  'self-serving-reviews',
];

type Json = Record<string, unknown>;

const ADDRESS = {
  '@type': 'PostalAddress',
  streetAddress: '123 Main Street',
  addressLocality: 'Ottawa',
  postalCode: 'K1A 0B1',
};
const PROFILE = 'https://maps.app.goo.gl/abc';
const COMPLETE: Json = {
  '@type': 'Dentist',
  name: 'Acme Dental',
  address: ADDRESS,
  telephone: '+1 613-555-0100',
  openingHoursSpecification: [{ opens: '09:00', closes: '17:00' }],
  geo: { latitude: 45.42153, longitude: -75.69719 },
  areaServed: 'Ottawa',
  hasMap: PROFILE,
  sameAs: ['https://www.facebook.com/acme'],
};

const ld = (...nodes: unknown[]): string =>
  nodes
    .map((node) => `<script type="application/ld+json">${JSON.stringify(node)}</script>`)
    .join('');

function crawl(
  site: Record<string, string>,
  status: Record<string, number> = {},
  langs: Record<string, string> = {},
): SeoFindingDocument[] {
  const pages = Object.entries(site).map(([path, body]) =>
    parseHtmlPage({
      url: `${HOST}${path}`,
      finalUrl: `${HOST}${path}`,
      status: status[path] ?? 200,
      redirectChain: [`${HOST}${path}`],
      headers: {},
      html: `<html${langs[path] ? ` lang="${langs[path]}"` : ''}><head><title>${path}</title><meta name="description" content="d"></head><body>${body}</body></html>`,
      originHost: 'acme.example',
      fetchedAt: '2026-12-30T00:00:00Z',
      renderedInChrome: false,
    }),
  );
  return computeFindings({ crawlId: 'c1', pages, statusByUrl: new Map(), unreadable: new Set() });
}

const without = (node: Json, key: string): Json =>
  Object.fromEntries(Object.entries(node).filter(([name]) => name !== key));

const local = (findings: SeoFindingDocument[]): SeoFindingDocument[] =>
  findings.filter((finding) => LOCAL_CATEGORIES.includes(finding.category));
const only = (
  site: Record<string, string>,
  category: FindingCategory,
): SeoFindingDocument | undefined => {
  const found = local(crawl(site)).filter((finding) => finding.category === category);
  expect(found.length).toBeLessThanOrEqual(1);
  return found[0];
};
const mismatches = (site: Record<string, string>, langs?: Record<string, string>): Json[] =>
  local(crawl(site, {}, langs))
    .filter((finding) => finding.category === 'business-details-mismatch')
    .map((finding) => finding.evidence);
const shownValues = (evidence: Json | undefined): string[] =>
  ((evidence?.values ?? []) as { value: string }[]).map(({ value }) => value);

describe('structured data rules', () => {
  const missing = (type: unknown, extra: Json = {}): string[] =>
    validateJsonLdParsed({ '@type': type, ...extra }).map((issue) => issue.message);

  it.each(['LocalBusiness', 'GeneralContractor', 'Dentist', 'AutoRepair', 'CafeOrCoffeeShop'])(
    'checks %s as a local business',
    (type) => {
      expect(missing(type)).toEqual([
        `Missing required property "name" for @type ${type}`,
        `Missing required property "address" for @type ${type}`,
      ]);
      expect(missing(type, { name: 'A', address: '1 King St' })).toEqual([]);
    },
  );

  it.each(['https://schema.org/Dentist', 'http://schema.org/Dentist', 'schema:Dentist'])(
    'understands %s',
    (type) => {
      expect(missing(type, { name: 'A' })).toEqual([
        'Missing required property "address" for @type Dentist',
      ]);
    },
  );

  it('checks every value of a type list, and reports a property once', () => {
    expect(missing(['Organization', 'Dentist'])).toEqual([
      'Missing required property "name" for @type Organization',
      'Missing required property "address" for @type Dentist',
    ]);
    expect(missing(['Thing', 'Product'], { name: 'A', image: 'i' })).toEqual([
      'Missing required property "offers" for @type Product',
    ]);
  });

  it('leaves unknown types, and names that only look like one, alone', () => {
    expect(missing('Person')).toEqual([]);
    expect(missing('constructor')).toEqual([]);
    expect(missing(['toString', 3])).toEqual([]);
    expect(missing(undefined)).toEqual([]);
  });

  it('lists every type in the on-page review', () => {
    const review = buildOnpageReview(`${HOST}/`, {
      finalUrl: `${HOST}/`,
      title: null,
      description: null,
      h1s: [],
      headings: [],
      internalLinks: [],
      jsonLd: [
        { parsed: { '@type': ['Organization', 'Dentist'] } },
        { parsed: { '@graph': [{ '@type': 'WebSite' }, { '@type': 'WebPage' }] } },
        { parsed: [{ '@type': 'FAQPage' }, null] },
        {},
      ],
    });
    expect(review.jsonLdTypes).toEqual([
      'Organization',
      'Dentist',
      'WebSite',
      'WebPage',
      'FAQPage',
    ]);
  });
});

describe('a site with no local business data', () => {
  it.each<[string, Record<string, string>]>([
    ['no structured data', { '/': '<a href="tel:6135550100">Call</a> <a href="tel:6135550199">x</a>' }],
    [
      'an organization with reviews',
      { '/': ld({ '@type': 'Organization', name: 'Acme', aggregateRating: { ratingValue: 5 } }) },
    ],
    ['broken structured data', { '/': '<script type="application/ld+json">{"@type":"Dentist",</script>' }],
    [
      'a review of another business',
      { '/': ld({ '@type': 'Review', itemReviewed: { '@type': 'Dentist', name: 'Other' } }) },
    ],
    [
      'a business on another site',
      { '/': ld({ '@type': 'Dentist', name: 'Other', url: 'https://other.example/' }) },
    ],
    [
      'a directory of businesses',
      {
        '/': '<h1>Find a dentist</h1>',
        '/a': ld({ ...COMPLETE, name: 'Bright Teeth', telephone: '613-555-0111', address: '1 King St', aggregateRating: {} }),
        '/b': ld({ ...COMPLETE, name: 'White Smile', telephone: '613-555-0122', address: '2 Queen St', review: [{}] }),
      },
    ],
    [
      'a directory that features one business on its home page',
      Object.fromEntries(
        ['/', '/a', '/b', '/c'].map((path, n) => [
          path,
          ld({ '@type': 'Restaurant', name: `Place${n}`, telephone: `613-555-012${n}`, aggregateRating: {} }),
        ]),
      ),
    ],
    [
      'an employer in a job posting only',
      { '/': ld({ '@type': 'Person', worksFor: { '@type': 'Dentist', name: 'Other' } }) },
    ],
  ])('gets none of these findings: %s', (_, site) => {
    expect(local(crawl(site))).toEqual([]);
  });

  it('gets none from a page that did not load', () => {
    expect(local(crawl({ '/': ld({ '@type': 'Dentist' }) }, { '/': 503 }))).toEqual([]);
  });
});

describe('recommended details', () => {
  const details = (site: Record<string, string>): SeoFindingDocument | undefined =>
    only(site, 'recommended-business-details');
  const missing = (site: Record<string, string>): Json[] =>
    (details(site)?.evidence.missing ?? []) as Json[];

  it('names each missing one, clearly as recommended', () => {
    const finding = details({ '/': ld({ '@type': 'Dentist', name: 'Acme Dental', address: ADDRESS }) });
    expect(finding).toMatchObject({
      severity: 'low',
      recommendation: true,
      url: `${HOST}/`,
      evidence: {
        required: false,
        business: 'Acme Dental',
        summary:
          'Recommended, not required: telephone, openingHoursSpecification, geo, areaServed, hasMap, sameAs.',
      },
    });
  });

  it('never makes a value up: what the site does not show is for the owner', () => {
    const evidence = details({
      '/': ld({ '@type': 'Dentist', name: 'Acme Dental', address: ADDRESS }),
    })?.evidence;
    expect((evidence?.missing as Json[]).map(({ siteShows }) => siteShows)).toEqual(
      Array(6).fill(null),
    );
    expect(evidence?.next).toBe(
      'Where siteShows is null, the site does not show it: ask the owner, never guess.',
    );
  });

  it('says where the site already shows it', () => {
    const all = missing({
      '/': ld({ '@type': 'Dentist', name: 'Acme Dental', address: ADDRESS }),
      '/contact': `<p>Call <a href="tel:+16135550100">us</a></p>
        <p>Open Monday to Friday 9am to 5pm</p><p>Proudly serving Ottawa and Kanata.</p>
        <a href="https://www.google.com/maps/place/Acme/@45.42153,-75.69719,17z">Map</a>
        <a href="https://www.facebook.com/">Facebook home</a>
        <a href="https://www.facebook.com/acme">Facebook</a>
        <a href="https://www.facebook.com/sharer/sharer.php?u=x">Share</a>`,
    });
    expect(all.map((entry) => [entry.property, entry.siteShows, entry.on])).toEqual([
      ['telephone', '+16135550100', `${HOST}/contact`],
      ['openingHoursSpecification', 'Monday to Friday 9am to 5pm', `${HOST}/contact`],
      ['geo', '45.42153, -75.69719', `${HOST}/contact`],
      ['areaServed', 'Proudly serving Ottawa and Kanata.', `${HOST}/contact`],
      ['hasMap', 'https://www.google.com/maps/place/Acme/@45.42153,-75.69719,17z', `${HOST}/contact`],
      ['sameAs', 'https://www.facebook.com/acme', `${HOST}/contact`],
    ]);
  });

  it.each([
    ['<h2>Hours</h2><table><tr><td>Mon</td><td>9:00</td><td>17:00</td></tr><tr><td>Sat</td><td>Closed</td></tr></table><p>Book now</p>', 'openingHoursSpecification', 'Mon 9:00 17:00 Sat Closed'],
    ['<p>Lundi au vendredi : 8 h 30 à 17 h</p><p>Bienvenue</p>', 'openingHoursSpecification', 'Lundi au vendredi : 8 h 30 à 17 h'],
    ['<p>Open 24 hours</p>', 'openingHoursSpecification', 'Open 24 hours'],
    ['<h3>Service areas</h3><ul><li>Ottawa</li><li>Kanata</li></ul>', 'areaServed', 'Service areas Ottawa Kanata'],
    ['<p>We <b>serve</b> coffee on Sunday</p>', 'openingHoursSpecification', null],
    ['<p>We <b>serve</b> coffee on Sunday</p>', 'areaServed', null],
    ['<iframe src="//www.google.com/maps/embed?pb=!1d1!2d-75.69719!3d45.42153"></iframe>', 'geo', '45.42153, -75.69719'],
    ['<a href="https://www.google.com/maps/place/A/@1.5,2.5,17z/data=!3d45.42153!4d-75.69719">x</a>', 'geo', '45.42153, -75.69719'],
  ])('reads %s', (body, property, value) => {
    const all = missing({
      '/': ld({ '@type': 'Dentist', name: 'Acme Dental', address: ADDRESS }),
      '/about': body,
    });
    expect(all.find((entry) => entry.property === property)?.siteShows).toBe(value);
  });

  it('fits a tool answer', () => {
    const long = 'x'.repeat(150);
    const finding = details({
      '/': ld({ '@type': 'Dentist', name: 'Acme Dental', address: ADDRESS }),
      '/contact': `<a href="tel:6135550100">x</a><p>Open Monday 9am ${long}</p><p>Proudly serving ${long}</p>
        <a href="https://www.google.com/maps/place/Acme+Dental/@45.42153,-75.69719,17z?${long.repeat(3)}">Map</a>
        <a href="https://www.facebook.com/${long}">f</a>${[1, 2, 3, 4].map((n) => `<a href="https://www.facebook.com/${n}${'a'.repeat(80)}">f</a>`).join('')}`,
    });
    expect(JSON.stringify(finding).length).toBeLessThan(1850);
    expect(finding?.evidence.missing).toContainEqual(
      expect.objectContaining({ property: 'hasMap', siteShows: 'a link that is too long to show' }),
    );
    expect(finding?.evidence.missing).toContainEqual(
      expect.objectContaining({ property: 'sameAs', siteShows: expect.stringContaining('com/1aaa') }),
    );
    expect(JSON.stringify(finding)).not.toContain(`com/${long}`);
  });

  it('says nothing when all are there, on one node or spread over several', () => {
    expect(details({ '/': ld(COMPLETE) })).toBeUndefined();
    const { telephone, geo, ...rest } = COMPLETE;
    expect(
      details({ '/': ld(rest), '/contact': ld({ '@type': 'Dentist', name: 'Acme Dental', telephone, geo }) }),
    ).toBeUndefined();
  });

  it('looks at the local business, not at an organization next to it', () => {
    const { telephone, ...rest } = COMPLETE;
    const organization = { '@type': 'Organization', name: 'Acme Dental', telephone };
    expect(missing({ '/': ld(rest, organization) }).map((entry) => entry.property)).toEqual([
      'telephone',
    ]);
  });

  it('accepts older names and a position inside location, but not an empty value', () => {
    const { geo, hasMap, areaServed, ...rest } = COMPLETE;
    expect(
      details({ '/': ld({ ...rest, location: { geo }, map: hasMap, serviceArea: areaServed }) }),
    ).toBeUndefined();
    expect(missing({ '/': ld({ ...COMPLETE, telephone: ' ', sameAs: [] }) }).map((e) => e.property)).toEqual([
      'telephone',
      'sameAs',
    ]);
  });

  it('finds the business in a type list, a graph and a nested node', () => {
    const bare = { name: 'Acme Dental', address: ADDRESS };
    for (const node of [
      { '@type': ['Organization', 'Dentist'], ...bare },
      { '@graph': [{ '@type': 'WebSite' }, { '@type': 'Dentist', ...bare }] },
      { '@type': 'WebPage', about: { '@type': 'https://schema.org/Dentist', ...bare } },
    ]) {
      expect(details({ '/': ld(node) })).toBeDefined();
    }
  });

  it('looks at each place of a business with several', () => {
    const { telephone, ...rest } = COMPLETE;
    const kanata = { ...rest, address: { ...ADDRESS, streetAddress: '9 Oak Rd', postalCode: 'K2K 1A1' }, url: `${HOST}/kanata` };
    const site = {
      '/': ld({ ...COMPLETE, telephone, url: `${HOST}/` }) + '<a href="tel:6135550100">Ottawa</a>',
      '/kanata': ld(kanata),
    };
    expect(missing(site)).toEqual([
      expect.objectContaining({
        property: 'telephone',
        missingOn: [`${HOST}/kanata`],
        siteShows: null,
      }),
    ]);
    expect(
      missing({ ...site, '/kanata': `${ld(kanata)}<a href="tel:3435550177">Kanata</a>` })[0],
    ).toMatchObject({ siteShows: '3435550177', on: `${HOST}/kanata` });
  });
});

describe('which business is the own one', () => {
  const OTHER = { ...COMPLETE, name: 'Apex Dental', telephone: '343-555-0111' };
  const own = (site: Record<string, string>): unknown =>
    only(site, 'recommended-business-details')?.evidence.business;

  it('prefers the one on the home page, in any language', () => {
    const acme = ld(without(COMPLETE, 'geo'));
    const apex = ld(without({ ...OTHER, address: '7 Elm Rd, Ottawa' }, 'geo'));
    expect(own({ '/a': apex, '/': acme })).toBe('Acme Dental');
    expect(own({ '/a': apex, '/fr/': acme })).toBe('Acme Dental');
    expect(own({ '/a': apex, '/b': acme })).toBeUndefined();
  });

  it('joins nodes with one @id on a page', () => {
    const { telephone, geo, ...rest } = COMPLETE;
    expect(geo).toBeDefined();
    const finding = only(
      { '/': ld({ ...rest, '@id': '#a' }, { '@type': 'Dentist', '@id': '#a', telephone }) },
      'recommended-business-details',
    );
    expect(finding?.evidence.missing).toEqual([expect.objectContaining({ property: 'geo' })]);
  });

  it('needs more than a street to join two businesses', () => {
    const street = { streetAddress: '1 King St' };
    const acme = { '@type': 'Dentist', name: 'Acme', address: street };
    const apex = { '@type': 'Dentist', name: 'Apex', address: street };
    const inOttawa = { ...acme, address: { ...street, addressLocality: 'Ottawa' } };
    expect(own({ '/': ld(acme, apex) })).toBeUndefined();
    expect(own({ '/': ld(inOttawa, apex) })).toBeUndefined();
    expect(own({ '/': ld(apex, inOttawa) })).toBeUndefined();
  });

  it('takes the address of its location, and its url with or without www', () => {
    const { address, ...rest } = COMPLETE;
    const site = { '/': ld({ ...rest, url: 'https://www.acme.example/', location: { address } }) };
    expect(mismatches({ ...site, '/a': '<footer>123 Main St</footer>' })).toEqual([]);
    const [finding] = mismatches({ ...site, '/a': '<footer>99 Oak Ave</footer>' });
    expect(shownValues(finding)[0]).toBe('123 Main Street, Ottawa, K1A 0B1');
  });

  it('survives odd links and very deep structured data', () => {
    const deep = `${'{"a":'.repeat(20000)}1${'}'.repeat(20000)}`;
    const body = `<script type="application/ld+json">${deep}</script><a href="https://[bad">x</a><a href="tel:%zz">x</a>`;
    expect(local(crawl({ '/': ld(COMPLETE), '/odd': body }))).toEqual([]);
  });
});

describe('phone numbers across the site', () => {
  it.each([
    '<footer>(613) 555-0100</footer>',
    '<a href="tel:6135550100">Call</a>',
    '<header><a href="tel:+1%20613-555-0100">Call</a></header>',
    '<footer>Tel 613.555.0100 Fax 613-555-0102</footer>',
    '<p>Fax: <a href="tel:6135550102">613-555-0102</a></p>',
    '<p>Our supplier: 613-555-0199</p>',
    '<footer>613-555-0100 or toll-free 1-800-555-0199</footer>',
    '<header>1-800-555-0199</header><footer>613-555-0100</footer>',
    '<header>1-877-555-0199</header>',
    '<header>613-555-0100</header><a href="tel:6135550151">Ann</a><a href="tel:6135550152">Bob</a>',
    '<footer>613-555-0100</footer><p>Helpline: <a href="tel:2125550111">call</a></p>',
  ])('finds no difference in %s', (body) => {
    expect(mismatches({ '/': ld(COMPLETE), '/about': body })).toEqual([]);
  });

  it.each([
    ['a link in the text', '/service', '<a href="tel:6135550199">Call</a>', 'body'],
    ['the footer', '/service', '<footer>(613) 555-0199</footer>', 'footer'],
    ['the header', '/service', '<header>(613) 555-0199</header>', 'header'],
    ['an address block', '/service', '<address>613-555-0199</address>', 'body'],
    ['the text of a contact page', '/contact-us', '<p>Call <b>613</b>-555-0199</p>', 'body'],
    [
      'a contact page, with the right one in the header',
      '/contact',
      '<header>(613) 555-0100</header><p><a href="tel:6135550199">Call</a></p>',
      'body',
    ],
    [
      'the header, with the right one in the footer',
      '/service',
      '<header>(613) 555-0199</header><footer>(613) 555-0100</footer>',
      'header',
    ],
  ])('reports another number in %s', (_, path, body, where) => {
    const [finding, ...rest] = mismatches({ '/': ld(COMPLETE), [path]: body });
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({ field: 'phone', next: expect.stringContaining('Ask the owner') });
    const values = finding!.values as Json[];
    expect(values[0]).toMatchObject({ value: '+1 613-555-0100', pages: expect.arrayContaining([`${HOST}/`]) });
    expect(values[1]).toMatchObject({ in: where, pages: [`${HOST}${path}`], pageCount: 1 });
    expect(values).toHaveLength(2);
  });

  it('reports a number in the text of several pages, with the right one in the header', () => {
    const body = '<header>(613) 555-0100</header><p><a href="tel:6135550199">Call</a></p>';
    const [finding] = mismatches({ '/': ld(COMPLETE), '/a': body, '/b': body });
    expect(shownValues(finding)).toEqual(['+1 613-555-0100', '6135550199']);
  });

  it('names every part of the page that shows it', () => {
    const [finding] = mismatches({
      '/': ld(COMPLETE),
      '/a': '<header>613-555-0199</header><footer>613-555-0199</footer>',
    });
    expect((finding!.values as Json[])[1]).toMatchObject({ in: 'header, footer' });
  });

  it('reports three unknown numbers on a page', () => {
    const three = [1, 2, 3].map((n) => `<a href="tel:613555020${n}">x</a>`).join('');
    expect(shownValues(mismatches({ '/': ld(COMPLETE), '/a': three })[0])).toHaveLength(4);
  });

  it('takes the most common number as the usual one', () => {
    const foot = (number: string): string => `<footer>${number}</footer>`;
    const [finding] = mismatches({
      '/': ld(without(COMPLETE, 'telephone')),
      '/a': foot('613-555-0199'),
      '/b': foot('613-555-0100, 613-555-0122'),
      '/c': foot('613-555-0100'),
      '/d': foot('613-555-0100'),
      '/e': foot('613-555-0122'),
    });
    expect(shownValues(finding)).toEqual(['613-555-0100', '613-555-0199']);
  });

  it('knows a second line by one page that shows both', () => {
    expect(
      mismatches({
        '/': ld(COMPLETE),
        '/a': '<footer>613-555-0100, 613-555-0199</footer>',
        '/b': '<footer>613-555-0199</footer>',
      }),
    ).toEqual([]);
  });

  it('is not misled by one page that shows an old number next to the right one', () => {
    const old = '<footer>613-555-0199</footer>';
    const [finding] = mismatches({
      '/': ld(COMPLETE),
      '/a': old,
      '/b': old,
      '/c': old,
      '/news': '<footer>Our number changed from 613-555-0199 to 613-555-0100</footer>',
    });
    expect((finding!.values as Json[])[1]).toMatchObject({ value: '613-555-0199', pageCount: 3 });
  });

  it('compares toll-free numbers with each other', () => {
    const [finding] = mismatches({
      '/': ld({ ...COMPLETE, telephone: '1-800-555-0100' }),
      '/a': '<footer>1-888-555-0199</footer>',
      '/b': '<footer>613-555-0100</footer>',
    });
    expect(shownValues(finding)).toEqual(['1-800-555-0100', '1-888-555-0199']);
  });

  it('reports two blocks of structured data that disagree', () => {
    const other = { '@type': 'Organization', name: 'Acme Dental', telephone: '613-555-0199' };
    const [finding] = mismatches({ '/': ld(COMPLETE), '/about': ld(other) });
    expect(shownValues(finding)).toEqual(['+1 613-555-0100', '613-555-0199']);
  });

  it.each<[string, Json]>([
    ['a contact point', { contactPoint: { telephone: '613-555-0199' } }],
    ['a list', { telephone: ['613-555-0100', '613-555-0199'] }],
    ['a fax number', { faxNumber: '613-555-0199' }],
  ])('accepts a second number the business lists as %s', (_, extra) => {
    expect(
      mismatches({
        '/': ld({ ...COMPLETE, ...extra }),
        '/about': `<a href="tel:6135550199">x</a>${ld({ '@type': 'Dentist', name: 'Acme Dental', telephone: '613-555-0199' })}`,
      }),
    ).toEqual([]);
  });

  it('compares pages with each other when no number is marked up', () => {
    const rest = without(COMPLETE, 'telephone');
    const site = {
      '/': ld(rest) + '<footer>613-555-0100</footer>',
      '/a': '<footer>(613) 555 0100</footer>',
    };
    expect(mismatches(site)).toEqual([]);
    const [finding] = mismatches({ ...site, '/b': '<footer>613-555-0199</footer>' });
    expect(shownValues(finding)).toEqual(['613-555-0100', '613-555-0199']);
    expect((finding!.values as Json[])[0]).toMatchObject({ pageCount: 2, in: 'footer' });
  });

  it('leaves out a page that lists other companies', () => {
    const partners = [1, 2, 3, 4].map((n) => `<a href="tel:613555020${n}">x</a>`).join('');
    expect(mismatches({ '/': ld(COMPLETE), '/partners': partners })).toEqual([]);
  });

  it('accepts a number per place', () => {
    const kanata = {
      ...COMPLETE,
      url: `${HOST}/kanata`,
      telephone: '343-555-0177',
      address: { ...ADDRESS, streetAddress: '9 Oak Rd', postalCode: 'K2K 1A1' },
    };
    expect(
      mismatches({ '/': ld(COMPLETE), '/kanata': `${ld(kanata)}<a href="tel:3435550177">x</a>` }),
    ).toEqual([]);
  });

  it('accepts a head office number next to several places', () => {
    const kanata = { ...COMPLETE, url: `${HOST}/kanata`, telephone: '343-555-0177', address: '9 Oak Rd, Ottawa, ON K2K 1A1' };
    const office = { '@type': 'Organization', name: 'Acme Dental', telephone: '343-555-0188' };
    expect(mismatches({ '/': ld(COMPLETE), '/kanata': ld(kanata), '/about': ld(office) })).toEqual([]);
  });

  it('ignores a department and a business on another site', () => {
    const number = { '@type': 'Dentist', name: 'Acme Dental', telephone: '613-555-0199' };
    expect(
      mismatches({
        '/': ld({ ...COMPLETE, department: number }),
        '/partner': ld({ ...number, url: 'https://other.example' }),
      }),
    ).toEqual([]);
  });

  it('keeps the answer short', () => {
    const pages = Object.fromEntries(
      Array.from({ length: 40 }, (_, n) => [`/p${n}`, `<footer>613-555-02${10 + (n % 12)}</footer>`]),
    );
    const [finding] = mismatches({ '/': ld(COMPLETE), ...pages });
    expect(finding!.values).toHaveLength(6);
    expect(JSON.stringify(finding).length).toBeLessThan(1800);
    expect((finding!.values as Json[])[1]).toMatchObject({ pageCount: 4 });
    expect((finding!.values as { pages: string[] }[])[1]!.pages).toHaveLength(3);
  });
});

describe('addresses across the site', () => {
  it.each([
    '<footer>123 Main St., Ottawa, ON K1A 0B1</footer>',
    '<address>Suite 2, 123 Main Street, Ottawa</address>',
    '<footer>123 Main St K1A 0B1 and 9 Oak Rd K2K 1A1</footer>',
    '<p>The job at 77 Elm Street went well</p>',
    '<footer>123 Main St</footer><address>77 Elm Street</address>',
    '<footer>25 years of paving the way</footer>',
    '<footer>100 smiles on the road</footer>',
    '<footer>5 minute drive from 3 great places</footer>',
  ])('finds no difference in %s', (body) => {
    expect(mismatches({ '/': ld(COMPLETE), '/about': body })).toEqual([]);
  });

  it.each([
    ['/about', '<footer>99 Main St, Ottawa, ON K1A 0B1</footer>'],
    ['/about', '<address>123 Main St, Ottawa, ON K2P 1L4</address>'],
    ['/contact', '<p>Find us at 99 Oak Avenue</p>'],
  ])('reports another address on %s: %s', (path, body) => {
    const [finding, ...rest] = mismatches({ '/': ld(COMPLETE), [path]: body });
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({ field: 'address' });
    expect(shownValues(finding)[0]).toBe('123 Main Street, Ottawa, K1A 0B1');
    expect(shownValues(finding)).toHaveLength(2);
  });

  it.each([
    ['1200, rue Saint-Denis', '1200 rue St-Denis'],
    ['55 First Avenue', '55 1st Ave.'],
    ['8, chemin de la Montagne', '8 ch. de la Montagne'],
  ])('sees %s and %s as one', (marked, shown) => {
    const site = (address: string): Record<string, string> => ({
      '/': ld({ ...COMPLETE, address: { ...ADDRESS, streetAddress: marked } }),
      '/about': `<footer>${address}</footer>`,
    });
    expect(mismatches(site(shown))).toEqual([]);
    expect(mismatches(site(shown.replace(/^\d+/, '99')))).toHaveLength(1);
  });

  const moved = { ...COMPLETE, address: '9 Oak Rd, Ottawa, ON K2K 1A1' };

  it('reports two blocks of structured data that disagree', () => {
    const [finding] = mismatches({ '/': ld(COMPLETE), '/about': ld(moved) });
    expect(finding).toMatchObject({ field: 'address' });
    expect(shownValues(finding)).toEqual(['123 Main Street, Ottawa, K1A 0B1', '9 Oak Rd, K2K 1A1']);
  });

  it('accepts several places', () => {
    const third = { ...COMPLETE, address: '7 Elm Rd, Ottawa, ON K3K 1A1' };
    expect(mismatches({ '/': ld(COMPLETE, moved) })).toEqual([]);
    expect(mismatches({ '/': ld(COMPLETE), '/k': ld({ ...moved, url: `${HOST}/k` }) })).toEqual([]);
    expect(mismatches({ '/': ld(COMPLETE), '/k': ld(moved), '/e': ld(third) })).toEqual([]);
  });

  it('compares pages with each other when no address is marked up', () => {
    const rest = without(COMPLETE, 'address');
    const [finding] = mismatches({
      '/': ld(rest) + '<footer>123 Main St</footer>',
      '/a': '<footer>123 Main Street</footer>',
      '/b': '<footer>99 Oak Avenue</footer>',
    });
    expect(shownValues(finding)).toEqual(['123 Main St', '99 Oak Avenue']);
  });
});

describe('names across the site', () => {
  const siteName = (name: string): string => `<meta property="og:site_name" content="${name}">`;

  it.each([
    siteName('Acme Dental Inc.'),
    ld({ '@type': 'Organization', name: 'ACME Dental', telephone: '613-555-0100' }),
    ld({ '@type': 'Organization', name: 'Apex Dental', telephone: '343-555-0111' }),
  ])('finds no difference in %s', (body) => {
    expect(mismatches({ '/': ld(COMPLETE), '/about': body })).toEqual([]);
  });

  it.each([
    [siteName('Apex Dental'), 'og:site_name'],
    [ld({ '@type': 'Organization', name: 'Apex Dental', telephone: '613-555-0100' }), 'JSON-LD'],
    [ld({ '@type': 'Dentist', name: 'Apex Dental', address: ADDRESS }), 'JSON-LD'],
  ])('reports another name in %s', (body, where) => {
    const [finding, ...rest] = mismatches({ '/': ld(COMPLETE), '/about': body });
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({ field: 'name' });
    expect(finding!.values).toEqual([
      expect.objectContaining({ value: 'Acme Dental', in: 'JSON-LD' }),
      expect.objectContaining({ value: 'Apex Dental', in: where, pages: [`${HOST}/about`] }),
    ]);
  });

  it('accepts a name per language, per place, and a numbered company', () => {
    const french = { ...COMPLETE, name: 'Clinique Dentaire Sommet' };
    expect(
      mismatches({ '/': ld(COMPLETE), '/fr': `${siteName(french.name)}${ld(french)}` }),
    ).toHaveLength(1);
    expect(
      mismatches(
        { '/': ld(COMPLETE), '/fr': `${siteName(french.name)}${ld(french)}` },
        { '/': 'en-CA', '/fr': 'fr-CA' },
      ),
    ).toEqual([]);
    expect(
      mismatches({
        '/': ld({ ...COMPLETE, name: 'Acme Clinic Ottawa' }),
        '/kanata': ld({
          ...COMPLETE,
          name: 'Acme Clinic Kanata',
          url: `${HOST}/kanata`,
          address: '9 Oak Rd, Ottawa, ON K2K 1A1',
        }),
        '/legal': ld({ '@type': 'Organization', name: '9123-4567 Québec inc.', telephone: '613-555-0100' }),
      }),
    ).toEqual([]);
  });

  it('compares a name that starts with a number', () => {
    expect(
      mismatches({ '/': ld({ ...COMPLETE, name: '1000 Islands Dental' }), '/a': siteName('1000 Isles') }),
    ).toHaveLength(1);
  });

  it('accepts another name the business lists for itself', () => {
    expect(
      mismatches({ '/': ld({ ...COMPLETE, alternateName: 'ADC' }), '/a': siteName('ADC') }),
    ).toEqual([]);
  });
});

describe('link to the Google Business Profile', () => {
  const noMap = without(COMPLETE, 'hasMap');
  const finding = (body: string, node: Json = noMap): SeoFindingDocument | undefined =>
    only({ '/': ld(node), '/contact': body }, 'google-business-profile-link');

  it('is recommended when there is none, and comes from the owner', () => {
    expect(finding('')).toMatchObject({
      severity: 'low',
      recommendation: true,
      evidence: { required: false, next: expect.stringContaining('Ask the owner') },
    });
  });

  it.each([
    'https://www.google.com/maps/search/?api=1&query=123+Main+St',
    'https://www.google.com/maps/dir/?api=1&destination=Ottawa',
    'https://maps.google.com/?q=123+Main+St',
    'https://example.com/maps/place/acme',
  ])('is still recommended with %s', (href) => {
    expect(finding(`<a href="${href}">Map</a>`)).toBeDefined();
  });

  it.each([
    'https://maps.app.goo.gl/abc',
    'https://goo.gl/maps/abc',
    'https://g.page/acme',
    'https://g.co/kgs/abc',
    'https://www.google.ca/maps/place/Acme/@45.4,-75.6',
    'https://maps.google.com/?cid=123',
    'https://search.google.com/local/writereview?placeid=abc',
    'https://www.google.com/maps/search/?api=1&query=Acme&query_place_id=abc',
  ])('is there with %s', (href) => {
    expect(finding(`<a href="${href.replace(/&/g, '&amp;')}">Map</a>`)).toBeUndefined();
  });

  it('is there when the structured data has it', () => {
    expect(finding('', { ...noMap, hasMap: PROFILE })).toBeUndefined();
    expect(finding('', { ...noMap, hasMap: { '@type': 'Map', url: PROFILE } })).toBeUndefined();
    expect(finding('', { ...noMap, sameAs: ['https://x.com/acme', PROFILE] })).toBeUndefined();
  });

  it('is still recommended when the structured data links to another site', () => {
    expect(finding('', { ...noMap, sameAs: ['https://example.com/maps/place/acme'] })).toBeDefined();
  });

  it('does not count an embedded map', () => {
    expect(finding('<iframe src="https://www.google.com/maps/embed?pb=!2d-75.69719!3d45.42153"></iframe>')).toBeDefined();
  });
});

describe('reviews of the business on its own site', () => {
  const reviews = (site: Record<string, string>): SeoFindingDocument | undefined =>
    only(site, 'self-serving-reviews');

  it.each<[string, Json, string]>([
    ['aggregateRating', { ...COMPLETE, aggregateRating: { ratingValue: 5 } }, 'Dentist: aggregateRating'],
    ['review', { ...COMPLETE, review: [{ '@type': 'Review' }] }, 'Dentist: review'],
  ])('warns about %s', (_, node, property) => {
    expect(reviews({ '/': ld(node) })).toMatchObject({
      severity: 'medium',
      recommendation: true,
      evidence: {
        summary: expect.stringContaining('Google shows no review stars'),
        properties: [property],
        pages: [`${HOST}/`],
        pageCount: 1,
      },
    });
  });

  it('warns about an organization, and a review that names the business', () => {
    const site = {
      '/': ld({ ...COMPLETE, '@id': '#acme' }),
      '/a': ld({ '@type': 'Organization', name: 'Acme Dental', aggregateRating: {} }),
      '/b': ld({ '@type': 'Review', itemReviewed: { '@type': 'Dentist', name: 'Acme Dental' } }),
      '/c': ld({ '@type': 'AggregateRating', itemReviewed: { '@id': '#acme' } }),
    };
    expect(reviews(site)?.evidence).toMatchObject({
      properties: [
        'Organization: aggregateRating',
        'Dentist: Review with itemReviewed',
        'Organization: AggregateRating with itemReviewed',
      ],
      pageCount: 3,
    });
  });

  it.each<[string, Json]>([
    ['none', {}],
    ['an empty list', { review: [] }],
    ['reviews of a product', { makesOffer: { '@type': 'Product', name: 'Brush', aggregateRating: {} } }],
  ])('says nothing about %s', (_, extra) => {
    expect(reviews({ '/': ld({ ...COMPLETE, ...extra }) })).toBeUndefined();
  });

  it('says nothing about a review of another business or a product', () => {
    expect(
      reviews({
        '/': ld(COMPLETE),
        '/a': ld({ '@type': 'Review', itemReviewed: { '@type': 'Dentist', name: 'Apex' } }),
        '/b': ld({ '@type': 'Review', itemReviewed: { '@type': 'Product', name: 'Acme Dental' } }),
        '/c': ld({
          '@type': 'Review',
          itemReviewed: { '@type': 'Dentist', name: 'Acme Dental', url: 'https://other.example/' },
        }),
      }),
    ).toBeUndefined();
  });
});

describe('a large site', () => {
  const many = (body: (n: number) => string): Record<string, string> =>
    Object.fromEntries(Array.from({ length: 3000 }, (_, n) => [n === 0 ? '/' : `/p${n}`, body(n)]));

  it.each<[string, (n: number) => string]>([
    ['one block on every page', () => `${ld(COMPLETE)}<footer>613-555-0100, 123 Main St</footer>`],
    ['nothing marked up but the name', () => `${ld({ '@type': 'Dentist', name: 'Acme' })}<footer>613-555-0100, 123 Main St</footer>`],
    ['another business on every page', (n) => ld({ '@type': 'Dentist', name: `B${n}`, telephone: `613555${1000 + n}` })],
  ])('is checked quickly: %s', (_, body) => {
    const site = many(body);
    const pages = Object.entries(site).map(([path, html]) =>
      parseHtmlPage({
        url: `${HOST}${path}`,
        finalUrl: `${HOST}${path}`,
        status: 200,
        redirectChain: [],
        headers: {},
        html,
        originHost: 'acme.example',
        fetchedAt: '',
        renderedInChrome: false,
      }),
    );
    const start = performance.now();
    checkLocalBusiness(pages);
    expect(performance.now() - start).toBeLessThan(15_000);
  }, 60_000);

  it('counts every page a repeated block is on', () => {
    const [finding] = mismatches({
      '/': ld(COMPLETE),
      '/a': ld(COMPLETE),
      '/b': ld({ '@type': 'Dentist', name: 'Acme Dental', telephone: '613-555-0199' }),
    });
    expect((finding!.values as Json[]).map(({ pageCount }) => pageCount)).toEqual([2, 1]);
  });
});

describe('the findings', () => {
  it('keep their fingerprint while their content changes', () => {
    const ids = (site: Record<string, string>): string[] =>
      local(crawl(site)).map((finding) => finding.fingerprint);
    const rest = without(COMPLETE, 'telephone');
    expect(ids({ '/': ld({ ...rest, sameAs: [] }) })).toEqual(ids({ '/': ld(rest) }));
  });

  it('give a complete site none', () => {
    expect(local(crawl({ '/': ld(COMPLETE), '/about': '<footer>(613) 555-0100</footer>' }))).toEqual([]);
  });
});
