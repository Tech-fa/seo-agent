import { findPageClaims, reviewPageClaims, sourceSupportsClaim } from './claims';
import type { ProofItem } from './proof';

const proof: ProofItem[] = [
  { id: 'p1', kind: 'project', text: 'We renovated 14 kitchens in 2025 for families in Orleans.', from: '/work' },
  { id: 'p2', kind: 'testimonial', text: 'They finished on time and cleaned up every day. Jane D.', from: '/about' },
];

function review(
  proposed: { text: string; source?: string }[],
  page = '',
  sitePages: { path: string; source: string }[] = [],
  previousHtml?: string,
) {
  return reviewPageClaims({
    proposed, proof, sitePages, uncheckedFiles: [],
    changedPages: [{ html: page, previousHtml }],
  });
}

describe('claims with a source', () => {
  it('shows where a claim came from', () => {
    expect(review([{ text: 'We renovated 14 kitchens in 2025.', source: 'p1' }])).toEqual([
      {
        text: 'We renovated 14 kitchens in 2025.',
        status: 'sourced',
        sourceKind: 'project',
        sourceFrom: '/work',
        sourceText: proof[0]!.text,
      },
    ]);
  });

  it('marks a claim without a source and one with an unknown source', () => {
    expect(
      review([{ text: 'We won an award.' }, { text: 'We are certified.', source: 'p99' }]),
    ).toEqual([
      { text: 'We won an award.', status: 'no_source' },
      { text: 'We are certified.', status: 'no_source' },
    ]);
  });

  it('marks a claim that its source does not say', () => {
    expect(review([{ text: 'We renovated 40 kitchens in 2025.', source: 'p1' }])[0]?.status).toBe('source_mismatch');
    expect(review([{ text: 'Jane said “they were the cheapest of all”.', source: 'p2' }])[0]?.status).toBe('source_mismatch');
    expect(review([{ text: 'Jane: “They cleaned up on time and finished every day.”', source: 'p2' }])[0]?.status).toBe('source_mismatch');
    expect(review([{ text: 'Fully insured master electricians', source: 'p1' }])[0]?.status).toBe('source_mismatch');
  });

  it.each([
    ['an added qualification', 'We renovated 14 kitchens in 2025 for families in Orleans and are licensed.', 'p1'],
    ['another place', 'We renovated 14 kitchens in 2025 for families in Kanata.', 'p1'],
    ['added praise', 'We renovated 14 kitchens in 2025 cheaper, faster and nicer than everyone.', 'p1'],
    ['a quote with its words moved around', 'We “renovated families in Orleans for kitchens in 2025”.', 'p1'],
    ['the opposite', 'We never renovated 14 kitchens in 2025.', 'p1'],
    ['a longer testimonial', 'They finished on time and cleaned up every day like clockwork. Jane D.', 'p2'],
    ['a testimonial in other words', 'They cleaned up every day and finished on time.', 'p2'],
  ])('marks %s', (_, text, source) => {
    expect(review([{ text, source }])[0]?.status).toBe('source_mismatch');
  });

  it('wants the exact words when the page shows a claim as a testimonial', () => {
    const text = 'In 2025 we renovated 14 kitchens';
    expect(review([{ text, source: 'p1' }])[0]?.status).toBe('sourced');
    expect(review([{ text, source: 'p1' }], `<blockquote>${text}</blockquote>`)[0]?.status).toBe('source_mismatch');
  });

  it('does not cut a claim out of a sentence that denies it', () => {
    expect(sourceSupportsClaim('finished on time', 'They never finished on time.')).toBe(false);
    expect(sourceSupportsClaim('finished on time', 'We never rush. They finished on time.')).toBe(true);
  });

  it('is not confused by a "no" elsewhere in the source', () => {
    const source = 'We renovated 14 kitchens in 2025 for families in Orleans. There were no delays.';
    expect(sourceSupportsClaim('We renovated 14 kitchens in Orleans', source)).toBe(true);
    expect(sourceSupportsClaim('We never renovated kitchens in Orleans', source)).toBe(false);
  });

  it('compares whole numbers, in figures or in words', () => {
    expect(sourceSupportsClaim('5 stars on Google', 'Rated 4.5 stars on Google')).toBe(false);
    expect(sourceSupportsClaim('500 kitchens renovated', '1,500 kitchens renovated')).toBe(false);
    expect(sourceSupportsClaim('We have twenty years of work', 'We have 20 years of work')).toBe(true);
    expect(sourceSupportsClaim('We have thirty years of work', 'We have 20 years of work')).toBe(false);
    expect(review([], '<p>We earned 5 stars on Google</p>', [{ path: '/', source: '<p>We earned 4.5 stars on Google</p>' }])[0]?.status).toBe('not_listed');
  });

  it('treats 1,200 and 1200 as equal but not 1.5 and 15', () => {
    expect(sourceSupportsClaim('It costs $1200', 'It costs $1,200 or more')).toBe(true);
    expect(sourceSupportsClaim('It takes 15 weeks', 'It takes 1.5 weeks')).toBe(false);
  });
});

describe('claims the agent did not list', () => {
  it('finds numbers, qualifications, results and testimonials on the page', () => {
    const page = `<html><head><title>Kitchens</title><meta name="description" content="Over 20 years of kitchens."></head><body>
      <h1>Kitchens</h1><p>We care about kitchens. We are fully licensed. Our team installed the cabinets.</p>
      <blockquote>Best team ever, truly</blockquote><p>Step 2 comes next.</p><footer>© 2026 Shop</footer></body></html>`;
    expect(findPageClaims(page).map((row) => row.text)).toEqual([
      'Over 20 years of kitchens.',
      'We are fully licensed.',
      'Our team installed the cabinets.',
      'Best team ever, truly',
    ]);
    expect(review([], page).every((claim) => claim.status === 'not_listed')).toBe(true);
  });

  it.each([
    ['<p>Over twenty years of experience.</p>'],
    ['<p>Hundreds of homeowners trust us.</p>'],
    ['<p>Nine out of ten clients come back.</p>'],
    ['<p>Fully qualified and bonded electricians.</p>'],
    ['<p>Member of the BBB.</p>'],
    ['<img alt="Award-winning kitchen">'],
    ['<p>As one client put it, <q>they were simply wonderful</q></p>'],
    ['<p>As one client put it, ‘they were simply wonderful’</p>'],
    ['<script type="application/ld+json">{"aggregateRating":{"ratingValue":4.9,"reviewCount":212}}</script>'],
  ])('notices %s', (html) => {
    expect(review([], html).map((claim) => claim.status)).toEqual(['not_listed']);
  });

  it('reports a FAQ in structured data only when it states a fact', () => {
    const faq = (text: string) =>
      `<script type="application/ld+json">${JSON.stringify({ name: 'How long?', acceptedAnswer: { text } })}</script>`;
    expect(review([], faq('It depends on the room.'))).toEqual([]);
    expect(review([], faq('It takes 6 weeks.')).map((c) => c.text)).toEqual(['It takes 6 weeks.']);
  });

  it('is not satisfied by a bare number, or by a part that hides the rest', () => {
    const page = '<p>We serve 14 cities across Ontario.</p>';
    expect(review([{ text: '14', source: 'p1' }], page).map((c) => c.status)).toContain('not_listed');
    const more = '<p>We renovated 14 kitchens in 2025 and nobody in Kanata does it better.</p>';
    expect(
      review([{ text: 'We renovated 14 kitchens in 2025', source: 'p1' }], more).map((c) => c.status),
    ).toEqual(['sourced', 'not_listed']);
  });

  it('reports only what a change adds to a page that existed', () => {
    const before = '<p>We won 5 awards.</p>';
    const after = `${before}<blockquote>Best crew in Canada. Bob</blockquote>`;
    expect(review([], after, [], before)).toEqual([
      { text: 'Best crew in Canada. Bob', status: 'not_listed' },
    ]);
  });

  it('stays fast on a large site', () => {
    const filler = `<p>${'Some words about our daily work here. '.repeat(600)}</p>`;
    const site = Array.from({ length: 200 }, (_, i) => ({ path: `/${i}`, source: filler }));
    const claims = Array.from({ length: 25 }, (_, i) => ({ text: `We finished job number ${i} last year.` }));
    const start = Date.now();
    expect(review(claims, '', site)).toHaveLength(25);
    expect(Date.now() - start).toBeLessThan(5000);
  });

  it('does not repeat a listed claim, but reports what a listed part leaves out', () => {
    const page = '<p>We renovated 14 kitchens in 2025 and won 3 awards.</p>';
    const whole = 'We renovated 14 kitchens in 2025 and won 3 awards.';
    expect(review([{ text: whole }], page)).toHaveLength(1);
    expect(
      review([{ text: 'We renovated 14 kitchens in 2025', source: 'p1' }], page).map((c) => c.status),
    ).toEqual(['sourced', 'not_listed']);
  });

  it('reports a quote when only a word of it was listed', () => {
    const page = '<blockquote>They were great and very cheap</blockquote>';
    expect(review([{ text: 'great' }], page).map((c) => c.status)).toEqual(['no_source', 'not_listed']);
    const long = '<blockquote>They repaired roof gutters windows doors quickly</blockquote>';
    expect(
      review([{ text: 'They repaired roof gutters windows doors' }], long).map((c) => c.status),
    ).toEqual(['no_source', 'not_listed']);
  });

  it('credits a statement that the site already made', () => {
    const footer = '<footer>Licensed and insured since 1998</footer>';
    expect(review([], footer, [{ path: '/', source: footer }])).toEqual([
      {
        text: 'Licensed and insured since 1998',
        status: 'sourced',
        sourceKind: 'site',
        sourceFrom: '/',
        sourceText: 'Licensed and insured since 1998',
      },
    ]);
    expect(review([], footer)[0]?.status).toBe('not_listed');
  });
});

describe('statements that need a source', () => {
  const texts = (html: string) => findPageClaims(html).map((row) => row.text);

  it.each([
    'We serve Toronto, Hamilton and Vancouver.',
    'Proudly serving Ottawa families.',
    'Our crew is based in Hull.',
    'Our team has renovated the Smith house.',
    'Our team’s completed the Smith house.',
  ])('finds "%s"', (sentence) => {
    expect(texts(`<p>${sentence}</p>`)).toEqual([sentence]);
  });

  it.each([
    'Every job is led by an engineer with a master degree.',
    'Our designer holds a diploma in interior design.',
    'Studies show that most people prefer white kitchens.',
    'According to the city, permits are rarely refused.',
  ])('finds the qualification or statistic in "%s"', (text) => {
    expect(texts(`<p>${text}</p>`)).toEqual([text]);
  });

  it.each(['We serve every customer with care.', 'It works well in winter.', 'Choose a door that fits.'])(
    'leaves "%s" alone',
    (sentence) => {
      expect(texts(`<p>${sentence}</p>`)).toEqual([]);
    },
  );

  it('reads text for shared links, tooltips and screen readers', () => {
    expect(
      texts(
        '<head><meta property="og:description" content="Rated 4.9 by 500 customers"><meta name="twitter:title" content="We won 3 awards"></head>' +
          '<body><p title="500 projects done">Hello</p><a aria-label="We won 9 awards" href="/">x</a></body>',
      ),
    ).toEqual(['Rated 4.9 by 500 customers', 'We won 3 awards', '500 projects done', 'We won 9 awards']);
  });

  it('reads every statement in structured data, but not contact details and addresses of files', () => {
    const data = {
      '@context': 'https://schema.org', '@type': 'LocalBusiness', name: 'Acme', telephone: '+1 555 123 4567',
      url: 'https://acme.example/1', image: '/img/1.png', address: { postalCode: 'K1A 0B1', streetAddress: '1 Main St' },
      award: ['Best of 2024', 'Top 10 builder'], foundingDate: 1987, description: '500 projects done', slogan: 'We love good wood', hasMap: 'https://maps.example/2024',
    };
    expect(texts(`<script type="application/ld+json">${JSON.stringify(data)}</script>`)).toEqual([
      'award: Best of 2024', 'award: Top 10 builder', 'foundingDate: 1987', '500 projects done',
    ]);
  });
});
