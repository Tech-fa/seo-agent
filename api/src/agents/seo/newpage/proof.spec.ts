import { collectProof, hasEnoughProof, isUsefulAnswer, suggestQuestions } from './proof';
import { findPageClaims } from './claims';
import type { SeoDiscoveryProfile } from '../profile.types';
import { hasUncheckedText, isPageFile, toPageHtml } from './page-files';
import { isSameTopic, mentionsAll, topicCoreTokens, topicKey } from './topic';

const queries = ['kitchen renovation', 'kitchen renovation cost', 'best kitchen renovations'];

function collect(body: string, options: { path?: string; head?: string } = {}) {
  return collectProof({
    queries,
    answers: [],
    pages: [
      {
        path: options.path ?? '/about',
        source: `<html><head><title>About us</title>${options.head ?? ''}</head><body>${body}</body></html>`,
      },
    ],
  });
}

describe('topic words', () => {
  it('keeps the subject and drops generic, plural and one-off words', () => {
    expect(topicCoreTokens(queries)).toEqual(['kitchen', 'renov']);
    expect(topicKey([...queries, 'kitchen renovation ideas 2026'])).toBe(topicKey(queries));
    expect(topicKey(['bathroom renovation'])).not.toBe(topicKey(queries));
  });

  it('ignores words that only describe the search, unless there is nothing else', () => {
    expect(topicCoreTokens(['best kitchen guide'])).toEqual(['kitchen']);
    expect(topicCoreTokens(['best price guide'])).toEqual(['best', 'guid', 'pric']);
  });

  it('reads accents and other alphabets', () => {
    expect(topicCoreTokens(['Rénovation de cuisine'])).toEqual(['cuisin', 'renov']);
    expect(topicCoreTokens(['تجديد المطبخ'])).toHaveLength(2);
  });
});

describe('close topics', () => {
  it('joins forms of one word but keeps short names apart', () => {
    const about = (query: string, text: string) => mentionsAll(text, topicCoreTokens([query]));
    expect(about('plumber ottawa', 'Plumbing work in Ottawa')).toBe(true);
    expect(about('heat pump installation', 'We installed a heat pump')).toBe(true);
    expect(about('AC repair', 'We repaired a furnace')).toBe(false);
    expect(about('AC repair', 'We repaired an AC unit')).toBe(true);
    expect(topicKey(['AC repair'])).not.toBe(topicKey(['TV repair']));
    expect(about('floor tiling', 'New floor tiles')).toBe(true);
    expect(about('window sizing', 'Window sizes')).toBe(true);
    expect(about('car towing', 'A car next to a tower')).toBe(false);
    expect(topicKey(['care home'])).not.toBe(topicKey(['car home']));
    expect(topicCoreTokens(['boat charter'])).toHaveLength(2);
    expect(topicCoreTokens(['how do we do it in de la'])).toEqual([]);
  });

  it('knows a topic again by its key or by a shared query', () => {
    const topic = (...rows: string[]) => ({ topicKey: topicKey(rows), queries: rows });
    const first = topic('widget sizing', 'widget sizing guide');
    const grown = topic('Widget sizing', 'widget fitting', 'widget width');
    expect(grown.topicKey).not.toBe(first.topicKey);
    expect(isSameTopic(first, grown)).toBe(true);
    expect(isSameTopic(first, topic('widget sizing chart'))).toBe(true);
    expect(isSameTopic(first, topic('widget fitting'))).toBe(false);
  });
});

describe('proof already on the site', () => {
  it.each([
    ['project', '<div class="project-card">Kitchen renovation for a family in Orleans</div>'],
    ['photo', '<img src="/k.jpg" alt="Kitchen renovation with oak island">'],
    ['testimonial', '<blockquote>Our kitchen renovation was done on time. Jane D.</blockquote>'],
    ['price', '<table><tr><td>Kitchen renovation</td><td>$18,500</td></tr></table>'],
    ['faq', '<details><summary>How long is a kitchen renovation?</summary><p>It usually takes a few weeks.</p></details>'],
    ['fact', '<p>We finished 14 kitchen renovation jobs last year.</p>'],
  ])('finds a %s', (kind, html) => {
    const { items } = collect(html);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: expect.stringMatching(/^p[0-9a-f]{6}$/), kind, from: '/about' });
  });

  it('keeps a price with its label and a question with its answer', () => {
    expect(
      collect('<h3>Kitchen renovation</h3><p>From $18,500</p>').items[0]?.text,
    ).toBe('Kitchen renovation: From $18,500');
    expect(
      collect(
        '<details><summary>How long is a kitchen renovation?</summary><p>It usually takes a few weeks.</p></details>',
      ).items[0]?.text,
    ).toBe('How long is a kitchen renovation? It usually takes a few weeks.');
  });

  it('finds a project page and structured data', () => {
    const project = collect(
      '<h1>Kitchen renovation in Kanata</h1><p>We opened the wall and moved the sink.</p><p>Then we painted everything again.</p>',
      { path: '/projects/kanata' },
    );
    expect(project.items.map((item) => item.kind)).toEqual(['project']);

    const head = `<script type="application/ld+json">${JSON.stringify([
      { '@type': 'Review', reviewBody: 'Loved our kitchen renovation' },
      {
        '@type': 'FAQPage',
        mainEntity: [
          {
            '@type': 'Question',
            name: 'Do you do kitchen renovation?',
            acceptedAnswer: { text: '<p>Yes</p>' },
          },
        ],
      },
      { '@type': 'Service', name: 'Kitchen renovation', offers: { price: 900, priceCurrency: 'CAD' } },
    ])}</script>`;
    expect(collect('', { head }).items.map((i) => [i.kind, i.text])).toEqual([
      ['testimonial', 'Loved our kitchen renovation'],
      ['price', 'Kitchen renovation: 900 CAD'],
      ['faq', 'Do you do kitchen renovation? Yes'],
    ]);
  });

  it('reads single-file components and skips template expressions', () => {
    const { items } = collectProof({
      queries,
      answers: [],
      pages: [
        {
          path: '/',
          source:
            '<script setup>const x = 1</script><template><section><p>We did 9 kitchen renovation jobs.</p><p>{{ count }} kitchen renovation jobs 2026</p></section></template>',
        },
      ],
    });
    expect(items.map((item) => item.text)).toEqual(['We did 9 kitchen renovation jobs.']);
  });

  it('ignores proof about another topic, general text and repeats', () => {
    expect(collect('<blockquote>Our bathroom renovation was done on time.</blockquote>').items).toEqual([]);
    expect(collect('<img alt="Company logo" src="l.png">').items).toEqual([]);
    expect(collect('<p>We love every kitchen renovation we do.</p>').items).toEqual([]);
    const topicPage = { path: '/kitchen-renovation' };
    expect(collect('<p>We are open 7 days a week.</p>', topicPage).items).toEqual([]);
    expect(
      collect('<h2>Kitchen renovation</h2><img src="v.jpg" alt="Our white van">').items,
    ).toEqual([]);
    const twice = '<p>We finished 14 kitchen renovation jobs.</p>';
    expect(collect(twice + twice).items).toHaveLength(1);
  });
});

describe('things that look like proof', () => {
  it.each([
    ['two pictures', '<img alt="Kitchen renovation with oak island"><img alt="Kitchen renovation in white">'],
    [
      'one review shown twice',
      `<blockquote>Loved our kitchen renovation. - Jane</blockquote><script type="application/ld+json">${JSON.stringify({ reviewBody: 'Loved our kitchen renovation.' })}</script>`,
    ],
    [
      'market prices',
      '<p>The average kitchen renovation in Canada costs $15,000 to $40,000.</p><p>Most kitchen renovation jobs take 6 weeks.</p>',
    ],
    [
      'invitations to click',
      '<div class="projects">Start your kitchen renovation project today</div><div class="reviews">Read our kitchen renovation reviews on Google</div>',
    ],
  ])('does not accept %s', (_, html) => {
    expect(collect(html).enough).toBe(false);
  });

  it('skips icons, but keeps own prices and longer copies', () => {
    expect(collect('<img alt="Kitchen renovation icon"><img src="/k.svg" alt="Kitchen renovation">').items).toEqual([]);
    expect(collect('<p>Our average kitchen renovation costs $20,000.</p>').items[0]?.kind).toBe('price');
    const long = '<blockquote>Loved our kitchen renovation. They were quick.</blockquote>';
    expect(
      collect(`<blockquote>Loved our kitchen renovation.</blockquote>${long}`).items.map((i) => i.text),
    ).toEqual(['Loved our kitchen renovation. They were quick.']);
  });

  it('gives an item the same id in every check, and different items different ids', () => {
    const one = '<p>We finished 14 kitchen renovation jobs.</p>';
    const two = '<blockquote>Our kitchen renovation went well.</blockquote>';
    const alone = collect(one).items[0]!.id;
    const both = collect(one + two).items;
    expect(both[1]!.id).toBe(alone);
    expect(both[0]!.id).not.toBe(alone);
  });
});

describe('page files', () => {
  it('reads Markdown as headings, quotes, photos and paragraphs', () => {
    const html = toPageHtml(
      'content/k.md',
      '---\ntitle: "Kitchens"\n---\n# Kitchen renovation\n\nWe did 9 kitchen renovation jobs.\n\n> Our **kitchen renovation** was on time.\n> Jane\n\n- A [kitchen renovation](/k) costs $900\n\n![Kitchen renovation in oak](/k.jpg)',
    )!;
    const { items } = collectProof({ queries, answers: [], pages: [{ path: '/k', source: html }] });
    expect(items.map((item) => [item.kind, item.text])).toEqual([
      ['testimonial', 'Our kitchen renovation was on time. Jane'],
      ['price', 'Kitchen renovation: A kitchen renovation costs $900'],
      ['fact', 'We did 9 kitchen renovation jobs.'],
      ['photo', 'Kitchen renovation in oak'],
    ]);
    expect(html).toContain('<title>Kitchens</title>');
  });

  it.each([
    ['content/k.md', '# Kitchens', true],
    ['pages/k.html', '<h1>Kitchens</h1>', true],
    ['app/kitchens/page.tsx', '', true],
    ['pages/kitchens.tsx', '', true],
    ['listed.ts', '', true],
    ['pages/price-table.html', '<div>Small and large</div>', false],
    ['src/pages/components/Hero.vue', '<h1>Hero</h1>', false],
    ['src/pages/__tests__/a.spec.tsx', '', false],
    ['pages/_app.tsx', '', false],
    ['src/views/helpers.ts', '', false],
    ['content/authors.json', '{}', false],
  ])('knows whether %s is a page', (file, source, expected) => {
    const profile = { pages: [{ path: '/l', sourceFiles: ['listed.ts'] }] } as unknown as SeoDiscoveryProfile;
    expect(isPageFile(file, source, profile)).toBe(expected);
  });

  it.each([
    ['a.vue', '<ReviewCard quote="Best team in Canada" author="Bob" />', true],
    ['a.vue', '<reviews-list :items="items" />', true],
    ['a.vue', '<p v-text="price" />', true],
    ['a.vue', '<template><p class="x">Plain words</p></template>', false],
    ['a.html', '<p>{{ price }}</p>', true],
    ['a.html', '<p title="x">Plain words</p>', false],
    ['reviews.json', '{}', true],
    ['style.css', 'a{}', false],
  ])('knows whether %s holding %s has text it cannot read', (file, source, expected) => {
    expect(hasUncheckedText(file, source)).toBe(expected);
  });

  it('does not read code as text', () => {
    expect(toPageHtml('pages/k.tsx', 'const a = `$1 kitchen renovation`;')).toBeNull();
  });

  it('survives markup nested thousands of levels deep', () => {
    const deep = `${'<div>'.repeat(6000)}We did 9 kitchen renovation jobs.${'</div>'.repeat(6000)}`;
    expect(collect(deep).items).toHaveLength(1);
  });
});

describe('enough proof', () => {
  it('needs two items, one of them first-hand', () => {
    expect(hasEnoughProof([])).toBe(false);
    expect(hasEnoughProof([{ kind: 'project' }])).toBe(false);
    expect(hasEnoughProof([{ kind: 'fact' }, { kind: 'faq' }])).toBe(false);
    expect(hasEnoughProof([{ kind: 'photo' }, { kind: 'fact' }])).toBe(false);
    expect(hasEnoughProof([{ kind: 'fact' }, { kind: 'project' }])).toBe(true);
    expect(hasEnoughProof([{ kind: 'photo' }, { kind: 'project' }])).toBe(true);
    expect(hasEnoughProof([{ kind: 'owner_answer' }, { kind: 'owner_answer' }])).toBe(true);
  });

  it('counts owner answers and never drops first-hand proof for general facts', () => {
    const facts = Array.from(
      { length: 80 },
      (_, i) => `<p>Kitchen renovation fact number ${i} is here.</p>`,
    ).join('');
    const { items, enough } = collectProof({
      queries,
      answers: [{ question: 'Which job?', answer: 'The Smith house on Elm Street' }],
      pages: [
        {
          path: '/',
          source: `${facts}<blockquote>Great kitchen renovation by the team.</blockquote>`,
        },
      ],
    });
    expect(enough).toBe(true);
    expect(items).toHaveLength(60);
    expect(items.slice(0, 2).map((item) => [item.kind, item.from])).toEqual([
      ['owner_answer', 'Which job?'],
      ['testimonial', '/'],
    ]);
  });

  it.each([
    'No', 'None', 'No, sorry', 'We do not have any', 'I have never done this', 'nothing yet',
    'we dont have any photos', 'n/a', 'Not sure. Maybe later.', "We haven't done one of these",
    'Non, nous avons rien', 'We have no idea what it costs', 'We have zero projects like that',
    'In 2025, no projects', 'For that kind of job, no projects', 'Without any real projects so far',
    'We have no “kitchen renovation” jobs',
  ])('does not count the answer "%s" as proof', (answer) => {
    expect(isUsefulAnswer(answer)).toBe(false);
    expect(
      collectProof({
        queries,
        pages: [],
        answers: [
          { question: 'a', answer },
          { question: 'b', answer: `${answer}!` },
        ],
      }),
    ).toEqual({ items: [], enough: false });
  });

  it.each([
    '$90', '12 jobs', 'It never costs more than $500.', 'It depends on the width of the wall.',
    'We renovated the Smith kitchen in May. There were no delays.',
    'We renovated the Smith kitchen in May without a single complaint.',
    'We finished a bakery kitchen in May with no delays.',
    'We did 14 bathrooms in 2025, nobody was unhappy.',
    'Jane D. said: "I would not hire anyone else for this."',
  ])('counts the answer "%s"', (answer) => {
    expect(isUsefulAnswer(answer)).toBe(true);
  });

  it('stays fast when many pages repeat or list a lot of proof', () => {
    const page = (i: number, unique: boolean) => ({
      path: `/p${i}`,
      source: Array.from(
        { length: 30 },
        (_, j) => `<p>Kitchen renovation option ${unique ? i * 100 + j : j} costs $${unique ? i * 100 + j : j}0</p>`,
      ).join(''),
    });
    const pages = Array.from({ length: 300 }, (_, i) => page(i, i % 2 === 0));
    const start = Date.now();
    expect(collectProof({ queries, pages, answers: [] }).items).toHaveLength(60);
    expect(Date.now() - start).toBeLessThan(8000);
  });

  it('asks only for the first-hand proof that is missing', () => {
    expect(suggestQuestions('kitchen renovation', [])).toHaveLength(4);
    const left = suggestQuestions('kitchen renovation', [
      { id: 'a', kind: 'price', text: '', from: '' },
      { id: 'b', kind: 'photo', text: '', from: '' },
    ]);
    expect(left).toHaveLength(2);
    expect(left.every((question) => question.includes('kitchen renovation'))).toBe(true);
  });
});

describe('Markdown and other page languages', () => {
  const claims = (source: string) => findPageClaims(toPageHtml('a.md', source)!).map((row) => row.text);

  it('reads the description in the front matter', () => {
    expect(claims('---\ntitle: "Hi"\ndescription: Rated 4.9 by 500 customers\n---\n# Hi\n')).toEqual([
      'Rated 4.9 by 500 customers',
    ]);
    expect(toPageHtml('a.md', `---\ntitle: "Bob's kitchens"\n---\n`)).toContain("<title>Bob's kitchens</title>");
  });

  it('ends a heading at the end of its line', () => {
    for (const end of ['\n', '\r\n']) {
      expect(toPageHtml('a.md', `# Hi${end}We did 5 jobs.${end}## More${end}Text`)).toContain(
        '<h1>Hi</h1>\n<p>We did 5 jobs.</p>\n<h2>More</h2>\n<p>Text</p>',
      );
    }
  });

  it('marks template code in Markdown as unchecked', () => {
    expect(hasUncheckedText('a.md', 'We completed 500 projects since {{ site.year }}.')).toBe(true);
    expect(hasUncheckedText('a.md', 'We completed 500 projects.')).toBe(false);
  });

  it('knows a page in a language it cannot read, and says that it is unchecked', () => {
    expect(isPageFile('pages/plumbing.pug', 'h1 Plumbing', null)).toBe(true);
    expect(isPageFile('pages/_mixin.pug', 'h1 Plumbing', null)).toBe(false);
    expect(isPageFile('styles/print.pug', 'h1 Plumbing', null)).toBe(false);
    expect(hasUncheckedText('pages/plumbing.pug', 'h1 Plumbing')).toBe(true);
  });

  it.each(['![', '[', '#', '[a](', ' '])('reads a long line of "%s" quickly', (part) => {
    const start = Date.now();
    toPageHtml('a.md', `---\ntitle: ${part.repeat(50_000)}x\n---\n${part.repeat(50_000)}x`);
    expect(Date.now() - start).toBeLessThan(3000);
  });
});
