import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createBareOriginFixture } from '../../../../test/fixtures/git/repo-harness';
import { testPack } from '../../../../test/packs/test-pack';
import { AgentsService } from '../../../core/agents/agents.service';
import { ChangesService } from '../../../core/changes/changes.service';
import { collectLatestCommitDiff, collectWorkingTreeDiff } from '../../../core/git/diff-collect';
import { defaultGitExec } from '../../../core/git/git-exec';
import { GitSettingsWatch } from '../../../core/git/git-settings-watch';
import { GitService } from '../../../core/git/git.service';
import { EventsService } from '../../../core/store/events.service';
import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import { seoGuardRules } from '../guard';
import {
  BUSINESS_DETAILS_SOURCE_RULE_ID,
  checkBusinessDetailsSource,
} from './details-source-gate';

const CONTACT = `<h1>Acme Dental</h1>
<p>123 Main Street West, Ottawa, ON K1A 0B1</p>
<p>Call (613) 555-0100, fax 613-555-0102</p>
<p>Open Monday to Friday 9am to 5:30pm</p>
<p>Serving Ottawa, Kanata and Stittsville</p>
<a href="https://www.facebook.com/acme">Facebook</a>
<a href="https://www.google.com/maps/place/Acme/@45.42153,-75.69719,17z">Map</a>
`;

describe('business details need a source', () => {
  let dir: string;
  const git = (...args: string[]): string =>
    execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
  const write = (path: string, text: string): void => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'details-source-'));
    git('init', '-q');
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'Test');
    write('contact.html', CONTACT);
    write('index.html', '<h1>Home</h1>\n');
    git('add', '.');
    git('commit', '-qm', 'site');
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  interface Known {
    ownerMessages?: string[];
    siteContactDetails?: unknown[];
  }
  const check = async (known: Known = {}): Promise<boolean> => {
    const { entries, unifiedDiff } = await collectWorkingTreeDiff(defaultGitExec, dir);
    return checkBusinessDetailsSource({
      workspacePath: dir,
      diff: unifiedDiff,
      entries,
      guardSupplement: {
        ownerMessages: () => known.ownerMessages ?? [],
        siteContactDetails: () => known.siteContactDetails ?? [],
      },
    });
  };
  const adds = (text: string, known?: Known): Promise<boolean> => {
    write('index.html', `<h1>Home</h1>\n${text}\n`);
    return check(known);
  };
  const hours = (days: string[], opens: string, closes: string): string =>
    `"openingHoursSpecification": [{"@type": "OpeningHoursSpecification", "dayOfWeek": ${JSON.stringify(days)}, "opens": "${opens}", "closes": "${closes}"}]`;

  it.each([
    '"telephone": "+1-613-555-0100"',
    "telephone: '6135550100',",
    '<a href="tel:+16135550100">Call us</a>',
    '<a href="tel:+1%20613%20555%200100">Call us</a>',
    '<p>Call 613.555.0100</p>',
    '"faxNumber": "+16135550102"',
    '"telephone": "911"',
    '"address": {"@type": "PostalAddress", "streetAddress": "123 Main St. W", "addressLocality": "Ottawa", "postalCode": "K1A0B1", "addressRegion": "ON", "addressCountry": "CA"}',
    '"address": "123 Main Street West, Ottawa"',
    '<span itemprop="streetAddress">123 Main Street West</span>',
    hours(['Monday', 'Tuesday', 'Friday'], '09:00', '17:30'),
    hours(['https://schema.org/Wednesday'], '09:00:00', '17:30:00'),
    '"openingHours": "Mo-Fr 09:00-17:30"',
    '<meta itemprop="openingHours" content="Mo-Fr 09:00-17:30">',
    '"areaServed": ["Ottawa", {"@type": "City", "name": "Kanata"}]',
    '"areaServed": "Ottawa and Stittsville"',
    '"geo": {"@type": "GeoCoordinates", "latitude": 45.42153, "longitude": "-75.69719"}',
    '"sameAs": ["https://facebook.com/acme/"]',
    '"hasMap": "https://www.google.com/maps/place/Acme/@45.42153,-75.69719,17z"',
    'telephone: site.phone, "telephone": `${phone}`, "sameAs": "{{ facebook }}"',
    '<p>In 2026 we fixed 1234 roofs</p>',
    // The same details, written another way.
    '"address": "123 Main Street West, Ottawa, Ontario, Canada"',
    '"areaServed": "Ottawa, Ontario"',
    '"areaServed": {"@type": "GeoCircle", "geoMidpoint": {"@type": "GeoCoordinates", "latitude": 45.42153}}',
    '<p>We are open Monday to Friday, 9:00 am to 5:30 pm</p>',
    '<p>Call 1-613-555-0100 now</p>',
    '<footer>123 Main St West<br>Ottawa K1A0B1</footer>',
    '<p>Proudly serving Kanata and Ottawa since 1990</p>',
    '<p>We fixed a roof at 99 Oak Avenue</p>',
    // Ordinary copy.
    '<p>Join our open house on January 15, 2027 from 7:00 pm to 9:00 pm on Friday</p>',
    '<p>Fluoride works for 4 hours: from 10:30 am to 2:30 pm</p>',
    '<p>Within 2 hours of the visit, do not eat before 8 pm</p>',
    '<p>Lab results in 48 hours. Dr. Lee starts at 7:45 am</p>',
    '<p>Our open days: Mondays for 5 to 10 people</p>',
    "const visit = { open: true, at: '10:30' };",
    '<p>Call before 2027-01-15</p><p>Call for price: 100 - 200 - 300</p>',
    '<svg><text>call 200 300 4000</text></svg>',
    '<p>+10 000 000 000 people</p>',
    '<p>Avoid the sun from 10 am to 4 pm after laser treatment</p>',
    '<p>Yoga for beginners runs every Saturday from 10am to 11am</p>',
    '<p>We serve Breakfast and Dinner</p><p>We serve Ottawa homeowners</p>',
    '<tr><td>Friday</td><td>9:00 am - 5:30 pm</td></tr>',
    '<p>We serve Canadian families</p><p>Proudly serving Ottawa Families</p>',
    '<footer>20 Years On The Road</footer><footer>5 Minute Drive</footer>',
    '<p>Open Mondays 9 to 5:30</p>',
    "labels = { areaServed: 'Service area', sameAs: 'Profiles' }",
    '{"@type": "City", "name": "Ottawa", "sameAs": "https://en.wikipedia.org/wiki/Ottawa"}',
    "site = { phone: 'Line 87654', mobile: '1234567890123456' }",
    '"address": {"type": "object", "name": "Address 1"}',
    '"latitude": 45.421531',
    '"streetAddress": "{{ site.address1 }}"',
    '<p>Our open house is on Sunday</p>',
    // Labels, schemas, examples and ordinary numbers.
    "telephone: 'Phone number', address: 'Please enter your address', openingHours: 'Heures'",
    "telephone: 'Téléphone', postalCode: 'Postal code'",
    '"telephone": {"type": "string", "description": "Main phone number"}',
    '<input type="tel" placeholder="(343) 555-0123">',
    '<svg viewBox="100 200 1024 768"><path d="M150 200 300 1000"/></svg>',
    '<td>250 300 1000</td><p>Part 100-200-3000</p>',
    // Details of someone else.
    '{"@type": "Article", "author": {"@type": "Person", "sameAs": "https://x.com/someone", "telephone": "343-555-0123"}}',
    '{"@type": "Event", "location": {"@type": "Place", "address": {"@type": "PostalAddress", "streetAddress": "9 Elm St"}}}',
  ])('passes what the site shows: %s', async (text) => {
    expect(await adds(text)).toBe(true);
  });

  it.each([
    '"telephone": "+1-613-555-0199"',
    "telephone: '6135550199',",
    '<a href="tel:+16135550199">Call us</a>',
    '<p>Call (613) 555-0199</p>',
    '"faxNumber": "+16135550199"',
    '"contactPoint": {"telephone": "+1 343 555 0100"}',
    '"address": {"streetAddress": "125 Main Street West"}',
    '"address": {"postalCode": "K2P 1L4"}',
    '"address": {"addressLocality": "Toronto"}',
    '"address": "125 Main Street West, Ottawa"',
    '<span itemprop="streetAddress">125 Main Street West</span>',
    '<meta itemprop="telephone" content="6135550199">',
    hours(['Monday'], '08:00', '17:30'),
    hours(['Monday'], '09:00', '18:00'),
    hours(['Saturday'], '09:00', '17:30'),
    hours(['Monday'], '00:00', '23:59'),
    '"openingHours": "Mo-Su 09:00-17:30"',
    '<meta itemprop="openingHours" content="Mo-Sa 09:00-17:30">',
    '"areaServed": ["Ottawa", {"@type": "City", "name": "Nepean"}]',
    '"areaServed": "Ottawa and Nepean"',
    '"areaServed": [\n  "Ottawa",\n  "Nepean"\n]',
    '"geo": {"latitude": 45.99999, "longitude": -75.69719}',
    '"sameAs": ["https://facebook.com/acm"]',
    '"sameAs": "https://facebook.com/acme-dental"',
    '"hasMap": "https://maps.app.goo.gl/made-up"',
    '<footer>99 Oak Avenue, Ottawa</footer>',
    '{"@type": "Service", "areaServed": "Toronto", "provider": {"@type": "Dentist", "name": "Acme"}}',
    '{"@type": "ContactPage", "telephone": "613-555-0199"}',
    '{"@type": "Dentist", "areaServed": {"@type": "City", "name": "Toronto"}}',
    '{"@type": "Event", "name": "Day"} {"@type": "Dentist", "telephone": "613-555-0199"}',
    '{"@type": "Dentist", "employee": {"@type": "Person"}, "telephone": "613-555-0199"}',
    '<p>Open 24/7</p>',
    '<p>We are open 24 hours</p>',
    '<a href="tel:+33123456789">',
    '<a href="tel:33123456789">',
    '<a href="tel:+1%20613%20555%200199">',
    '<span itemprop="telephone"><a itemprop="telephone" href="tel:+33123456789">x</a></span>',
    "site = { fax: '613-555-0199' }",
    "site = { street: '999 Fake Street' }",
    "site = { zip: '90210' }",
    '"areaServed": [{"name": "Ottawa", "@type": "City"}, "Toronto"]',
    '<p>Saturday: 9am to 5:30pm</p>',
    '<p>Open Saturdays 9 to 5:30</p>',
    '<p>Open Mondays 10 to 2</p>',
    '<p>Open Monday to Sunday 7am to 9pm since 1998</p>',
    "const site = { year: 2027, hours: 'Mon-Sun 7am-9pm' }",
    '<tr><td>Saturday</td><td>7am - 9pm</td></tr>',
    '<tr>\n<td>Mon.</td>\n<td>7am - 9pm</td>\n</tr>',
    '<dl><dt>Monday</dt><dd>7am - 9pm</dd></dl>',
    '<p>We serve Toronto homeowners</p>',
    '<p>Hours: 7am to 5:30pm</p>',
    '<h2>Hours</h2><p>Monday to Friday: 9am to 9pm</p>',
    '<p>We proudly serve Toronto.</p>',
    '<p>Call 613&nbsp;555&#8209;0199</p>',
    '"address": "King Street, Toronto"',
    "const areaServed: string[] = ['Toronto']",
    '<address>123 Main Street West, K2P 1L4</address>',
    '<p>Proudly serving Ottawa and Toronto</p>',
    '<p>Service areas: Nepean</p>',
    '"streetAddress": "4-123 Main Street West"',
    '"areaServed": "Ontario"',
    '"areaServed": {"@type": "GeoCircle", "geoRadius": "50000"}',
    '{"@type": "WebPage", "about": {"@type": "Dentist", "telephone": "343-555-0123"}}',
    '{"@type": "Dentist", "address": {"@type": "PostalAddress", "streetAddress": "9 Elm St"}}',
    '<a href="https://maps.app.goo.gl/made-up">Find us on Google</a>',
    '<a itemprop="sameAs" href="https://facebook.com/made-up">Facebook</a>',
    "'telephone' => '6135550199'",
    "'streetAddress' => '999 Fake Street'",
    '<LocalBusinessJsonLd streetAddress="999 Fake Street" />',
    "export const site = { phone: '6135550199' }",
    '"{\\"telephone\\":\\"6135550199\\"}"',
    '<p>Call 020 7946 0999</p>',
    '<p>Tél. 01 23 45 67 89</p>',
    '<p>Phone: 555-0199</p>',
    '<p>+1 613 555 0199</p>',
    '<p>Open Saturday 9am to 5:30pm</p>',
    '<p>Hours: Monday 7am to 5:30pm</p>',
    '"telephone": "1-800-FLOWERS"',
  ])('refuses what it does not: %s', async (text) => {
    expect(await adds(text)).toBe(false);
  });

  describe('inside a block that is already there', () => {
    const block = (area: string[], opens: string, day: string): string =>
      JSON.stringify(
        {
          '@type': 'Dentist',
          areaServed: area,
          sameAs: ['https://www.facebook.com/acme'],
          openingHoursSpecification: [{ dayOfWeek: [day], opens, closes: '17:30' }],
        },
        null,
        2,
      );
    beforeEach(() => {
      write('data.json', block(['Ottawa'], '09:00', 'Monday'));
      git('add', '.');
      git('commit', '-qm', 'data');
    });

    it.each([
      ['a known area', block(['Ottawa', 'Kanata'], '09:00', 'Monday'), true],
      ['a known day', block(['Ottawa'], '09:00', 'Friday'), true],
      ['an unknown area', block(['Ottawa', 'Nepean'], '09:00', 'Monday'), false],
      ['an unknown time', block(['Ottawa'], '07:00', 'Monday'), false],
      ['an unknown day', block(['Ottawa'], '09:00', 'Sunday'), false],
      [
        'an unknown profile',
        block(['Ottawa'], '09:00', 'Monday').replace('com/acme"', 'com/acme",\n    "https://instagram.com/made-up"'),
        false,
      ],
    ])('checks %s', async (_, text, passes) => {
      write('data.json', text);
      expect(await check()).toBe(passes);
    });
  });

  it.each(['café.html', 'été/à propos.html', 'my page.html'])(
    'does not take the change as proof in %s',
    async (path) => {
      write(path, '<p>Call (613) 555-0199</p>\n');
      expect(await check()).toBe(false);
      git('add', '.');
      git('commit', '-qm', 'more');
      expect(await check()).toBe(true);
      write(path, '<p>Call (613) 555-0199</p>\n<p>Call (613) 555-0188</p>\n');
      expect(await check()).toBe(false);
    },
  );

  it.each([2, 9, 11, 25, 39])(
    'knows a number on line %i of a page that changes on lines 10 and 30',
    async (line) => {
      const lines = Array.from({ length: 40 }, (_, n) => `<p>Line ${n + 1}</p>`);
      lines[line - 1] = '<p>Call (613) 555-0144</p>';
      write('page.html', lines.join('\n'));
      git('add', '.');
      git('commit', '-qm', 'page');
      lines[9] = '<p>New</p>';
      lines[29] = '<p>New</p>\n<p>More</p>';
      write('page.html', lines.join('\n'));
      expect(await check()).toBe(true);
      write('page.html', `${lines.join('\n')}\n<p>Call (613) 555-0155</p>`);
      expect(await check()).toBe(false);
    },
  );

  it('reads a path that git quotes', () => {
    write('café.html', '<p>Call (613) 555-0199</p>\n');
    git('add', '.');
    const diff = git('-c', 'core.quotepath=true', 'diff', 'HEAD');
    expect(diff).toContain('caf\\303\\251');
    expect(checkBusinessDetailsSource({ workspacePath: dir, diff })).toBe(false);
  });

  it('checks a file that is no longer there by its diff', () => {
    const diff = 'diff --git a/x.html b/x.html\n--- a/x.html\n+++ b/x.html\n@@ -1 +1,2 @@\n <p>a</p>\n+<a href="tel:6135550199">\n';
    expect(checkBusinessDetailsSource({ workspacePath: dir, diff })).toBe(false);
    expect(
      checkBusinessDetailsSource({ workspacePath: dir, diff: diff.replace('0199', '0100') }),
    ).toBe(true);
  });

  it.each([
    ['_data/site.yml', 'telephone: 613-555-0199\n', false],
    ['_data/site.yml', 'telephone: 613-555-0100\n', true],
    ['_data/site.yml', 'areaServed:\n  - Ottawa\n  - Nepean\n', false],
    ['_data/site.yml', 'areaServed:\n  - Ottawa\n  - "Kanata"\nother: Nepean\n', true],
    ['_data/site.yml', 'areaServed: [Ottawa, Nepean]\n', false],
    ['_data/site.yml', 'areaServed: [Ottawa, Kanata]\n', true],
    ['_data/site.yml', 'areaServed:\r\n  - Ottawa\r\n  - Nepean\r\n', false],
    ['tests/allergy.html', '<a href="tel:6135550199">', false],
    ['page.erb', '<a href="tel:6135550199">', false],
    ['_data/site.yml', 'sameAs:\n  - "https://www.facebook.com/made-up"\n', false],
    ['about.md', '---\naddressLocality: Toronto\n---\n', false],
    ['contact-us.html', '<p>Find us at 99 Oak Avenue</p>', false],
    ['contact-us.html', '<p>Find us at 123 Main Street West</p>', true],
    ['src/site.test.ts', "telephone: '613-555-0199'", true],
    ['tests/data.json', '"telephone": "613-555-0199"', true],
    ['logo.svg', '<a href="tel:6135550199">', true],
  ])('in %s, %j passes: %s', async (path, text, passes) => {
    write(path, text);
    expect(await check()).toBe(passes);
  });

  it.each([
    ['Call 613&nbsp;555&nbsp;0199', '613-555-0199'],
    ['<span>613</span> <span>555</span>-<b>0199</b>', '613-555-0199'],
    ['Call 1-800-FLOWERS', '+1 800-356-9377'],
    ['Call 1-800-356-9377', '1-800-FLOWERS'],
  ])('knows a number the site writes as %s', async (shown, number) => {
    expect(await adds(`"telephone": "${number}"`)).toBe(false);
    expect(await adds(`"telephone": "${number}"`, { ownerMessages: [shown] })).toBe(true);
  });

  it('knows what the owner writes about opening all day and a street without a number', async () => {
    const ownerMessages = ['We are open 24 hours a day, at King Street, Toronto'];
    expect(await adds('<p>We are open 24 hours</p>', { ownerMessages })).toBe(true);
    expect(await adds('"address": "King Street, Toronto"', { ownerMessages })).toBe(true);
  });

  it('knows an address that starts with its unit on the site', async () => {
    const ownerMessages = ['Suite 4, 77 First Street'];
    expect(await adds('"streetAddress": "77 First Street, Suite 4"', { ownerMessages })).toBe(true);
  });

  it('knows a unit without its word, and a distance in kilometres', async () => {
    const ownerMessages = ['4-77 First Street, we drive up to 50 km'];
    expect(await adds('"streetAddress": "77 First Street, Unit 4"', { ownerMessages })).toBe(true);
    const circle = '"areaServed": {"@type": "GeoCircle", "geoRadius": "50000"}';
    expect(await adds(circle, { ownerMessages })).toBe(true);
  });

  it.each(['Sunday\n7am to 3pm', '7am to 3pm\nSunday'])(
    'knows hours that stand next to their day: %j',
    async (shown) => {
      const sunday = hours(['Sunday'], '07:00', '15:00');
      expect(await adds(sunday)).toBe(false);
      expect(await adds(sunday, { ownerMessages: [shown] })).toBe(true);
    },
  );

  it('does not take the start of a longer number for the number', async () => {
    expect(await adds('"telephone": "613-555-0199"', { ownerMessages: ['613-555-01999'] })).toBe(false);
  });

  it('names files in the latest commit as they are', async () => {
    write('café.html', 'x');
    git('add', '.');
    git('commit', '-qm', 'accents');
    const { entries, unifiedDiff } = await collectLatestCommitDiff(defaultGitExec, dir);
    expect(entries.map(({ path }) => path)).toEqual(['café.html']);
    expect(unifiedDiff).toContain('+++ b/café.html');
  });

  it('knows an address with a line break, a unit and ordinal words', async () => {
    const ownerMessages = ['<p>77 First Street<br>Suite 4<br/>Saint-Laurent, QC</p>'];
    expect(await adds('"streetAddress": "4-77 1st St", "addressLocality": "Saint-Laurent"', { ownerMessages })).toBe(true);
    expect(await adds('"streetAddress": "77 First Street, Suite 5"', { ownerMessages })).toBe(false);
  });

  it('is quick when many pages change', async () => {
    const page = `<a href="tel:6135550100">x</a>${hours(['Monday'], '09:00', '17:30')}\n`.repeat(5);
    for (let n = 0; n < 200; n += 1) {
      write(`pages/${n}.html`, `${page}<p>${'word '.repeat(500)}</p>`);
    }
    const siteContactDetails = Array.from({ length: 5000 }, () => ({ business: { hours: 'Mon 9am' } }));
    git('add', '.');
    const diff = git('diff', 'HEAD');
    const start = performance.now();
    expect(
      checkBusinessDetailsSource({
        workspacePath: dir,
        diff,
        guardSupplement: { siteContactDetails: () => siteContactDetails },
      }),
    ).toBe(true);
    expect(performance.now() - start).toBeLessThan(15_000);
  }, 60_000);

  it.each<[string, string]>([
    ['braces that never close', '{ "telephone": "613-555-0100", '.repeat(5000)],
    ['deep nesting', `${'{"a":'.repeat(5000)}{"telephone": "613-555-0100"}${'}'.repeat(5000)}`],
    [
      'many locations on one line',
      JSON.stringify(
        Array(4000).fill({ '@type': 'Dentist', telephone: '613-555-0100', address: { street: '123 Main Street West' } }),
      ),
    ],
  ])('is quick with %s', async (_, text) => {
    write('data.json', text);
    const start = performance.now();
    expect(await check()).toBe(true);
    expect(performance.now() - start).toBeLessThan(15_000);
  }, 60_000);

  it('does not load the site when a change has no contact details', async () => {
    write('index.html', '<h1>New title</h1>\n');
    const load = jest.fn(() => []);
    const { entries, unifiedDiff } = await collectWorkingTreeDiff(defaultGitExec, dir);
    checkBusinessDetailsSource({
      workspacePath: dir,
      diff: unifiedDiff,
      entries,
      guardSupplement: { siteContactDetails: load, ownerMessages: load },
    });
    expect(load).not.toHaveBeenCalled();
  });

  it('passes a change without contact details', async () => {
    expect(await adds('<p>We have moved to new software.</p>')).toBe(true);
    expect(await check()).toBe(true);
  });

  it('passes a detail the owner gave, and only that one', async () => {
    const ownerMessages = ['Our mobile is 613 555 0199 and we also serve Nepean. Saturday 10 to 2.'];
    expect(await adds('"telephone": "+1-613-555-0199"', { ownerMessages })).toBe(true);
    expect(await adds('"areaServed": "Nepean"', { ownerMessages })).toBe(true);
    expect(await adds(hours(['Saturday'], '10:00', '14:00'), { ownerMessages })).toBe(true);
    expect(await adds('"telephone": "+1-613-555-0198"', { ownerMessages })).toBe(false);
  });

  it('passes a detail only the crawl saw, for example from a CMS', async () => {
    const siteContactDetails = [
      { business: { phones: [{ value: '(613) 555-0177', region: 'footer' }], hours: 'Sat 10am - 2pm' } },
      { jsonLd: [{ raw: '{"areaServed":"Almonte"}' }] },
    ];
    for (const text of ['<a href="tel:6135550177">', '"areaServed": "Almonte"', hours(['Saturday'], '10:00', '14:00')]) {
      expect(await adds(text)).toBe(false);
      expect(await adds(text, { siteContactDetails })).toBe(true);
    }
  });

  it('does not take the change itself as proof', async () => {
    write('about.html', '<p>Call 613-555-0199</p>\n');
    write('data/site.json', '{"telephone": "613-555-0199"}\n');
    expect(await check()).toBe(false);
    write('contact.html', `${CONTACT}<p>Call 613-555-0199</p>\n<p>Call 613-555-0199</p>\n`);
    rmSync(join(dir, 'about.html'));
    rmSync(join(dir, 'data'), { recursive: true });
    expect(await check()).toBe(false);
  });

  it('passes a detail that moves to another file', async () => {
    write('contact.html', '<h1>Acme Dental</h1>\n');
    expect(await adds('<p>Call (613) 555-0100</p>')).toBe(true);
  });

  it.each(['node_modules/x/index.js', 'tests/data.html', '.cache/a.json', 'package-lock.json', 'notes.log'])(
    'does not take %s for the site',
    async (path) => {
      write(path, '613-555-0199');
      git('add', '-f', '.');
      git('commit', '-qm', 'more');
      expect(await adds('<a href="tel:6135550199">')).toBe(false);
    },
  );

  it.each(['src/data/site.ts', 'content/about.md', 'src/Footer.vue'])(
    'takes %s for the site',
    async (path) => {
      write(path, '613-555-0199');
      git('add', '.');
      git('commit', '-qm', 'more');
      expect(await adds('<a href="tel:6135550199">')).toBe(true);
    },
  );

  it.each([
    ['Open daily 8:00 - 20:00', ['Sunday'], '08:00', '20:00'],
    ['Weekdays 9-5', ['Thursday'], '09:00', '17:00'],
    ['Weekends 10am–2pm', ['Sunday'], '10:00', '14:00'],
    ['Lundi au vendredi 8 h 30 à 17 h', ['Wednesday'], '08:30', '17:00'],
    ['Fri – Mon: 11:00 AM to 12:00 AM', ['Sunday'], '11:00', '00:00'],
    ['Open 24/7', ['Sunday'], '00:00', '23:59'],
    ['Opening hours\nMon\n9:00\n5:00', ['Monday'], '09:00', '17:00'],
  ])('reads "%s"', async (shown, days, opens, closes) => {
    expect(await adds(hours(days, opens, closes), { ownerMessages: [shown] })).toBe(true);
  });

  it('does not read a day or a time out of ordinary text', async () => {
    const ownerMessages = ['Su casa, we are open: fine', 'The 7 pm show'];
    expect(await adds(hours(['Wednesday'], '09:00', '17:30'), { ownerMessages: [] })).toBe(true);
    expect(await adds(hours(['Monday'], '19:00', '17:30'), { ownerMessages: ['x', '', 'The 7 pm show'] })).toBe(false);
    write('contact.html', '<p>we are open 9am to 5pm</p>\n');
    git('commit', '-qam', 'shorter');
    expect(await adds(hours(['Wednesday'], '09:00', '17:00'), { ownerMessages })).toBe(false);
  });
});

describe('the rule in a proposed change', () => {
  it('is mandatory and tells the agent to ask the owner', () => {
    const rule = seoGuardRules.find(({ id }) => id === BUSINESS_DETAILS_SOURCE_RULE_ID);
    expect(rule).toMatchObject({
      mandatory: true,
      description: expect.stringContaining('Ask the owner'),
    });
  });

  it('refuses a made-up number, then takes it from the owner, an answer or the crawl', async () => {
    const fx = createBareOriginFixture();
    const dir = mkdtempSync(join(tmpdir(), 'details-git-'));
    try {
      const sqlite = new SqliteStore(join(dir, 'store.sqlite'));
      const store = new StoreService();
      store.attachForTests(sqlite);
      const events = new EventsService();
      events.attachForTests(sqlite);
      const agents = new AgentsService(store);
      agents.registerPackForTests({
        ...testPack,
        manifest: { ...testPack.manifest, id: 'seo' },
        guardRules: seoGuardRules.filter(({ id }) => id === BUSINESS_DETAILS_SOURCE_RULE_ID),
      });
      const service = new GitService(agents, new ChangesService(), events, store, new GitSettingsWatch(events));
      service.attachGitForTests(defaultGitExec);
      const propose = async (number: string): Promise<string> => {
        writeFileSync(join(fx.cloneDir, 'contact.html'), `<a href="tel:${number}">Call</a>\n`);
        const result = await service.propose({
          workspacePath: fx.cloneDir,
          originUrl: fx.originUrl,
          publishBranch: 'main',
          buildCommand: 'true',
          kindId: 'seo',
          taskId: 'seo.t',
          instanceId: 'ins-1',
          workspaceId: 'ws-1',
          summary: 'contact',
          changeKind: 'page',
          targets: [],
        });
        return result.ok ? 'ok' : (result.refusal?.ruleId ?? 'other');
      };
      const message = (instanceId: string, sessionUpdate: string, text: string): void => {
        store.put('transcripts', { instanceId, update: { sessionUpdate, content: { type: 'text', text } } });
      };
      const refused = `seo.${BUSINESS_DETAILS_SOURCE_RULE_ID}`;

      expect(await propose('6135550199')).toBe(refused);
      message('ins-1', 'agent_message', 'I will use 613-555-0199');
      message('ins-2', 'user_message', 'It is 613-555-0199');
      expect(await propose('6135550199')).toBe(refused);
      message('ins-1', 'user_message', 'It is 613-555-0199');
      expect(await propose('6135550199')).toBe('ok');

      store.put('seo_pages', { instanceId: 'ins-2', business: { phones: [{ value: '613-555-0177' }] } });
      expect(await propose('6135550177')).toBe(refused);
      store.put('seo_pages', { instanceId: 'ins-1', business: { phones: [{ value: '613-555-0177' }] } });
      expect(await propose('6135550177')).toBe('ok');

      const answer = { question: 'Is it 613-555-0155?', answer: 'No, 613-555-0166' };
      store.put('seo_newpage_answers', { instanceId: 'ins-2', ...answer });
      expect(await propose('6135550166')).toBe(refused);
      store.put('seo_newpage_answers', { instanceId: 'ins-1', ...answer });
      expect(await propose('6135550155')).toBe(refused);
      expect(await propose('6135550166')).toBe('ok');
    } finally {
      fx.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
