import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { isMarkdownFile } from './markdown';
import type { SeoDiscoveryProfile } from '../profile.types';
import { countInboundLinksToPath, parsePageContentFromFile } from './parse-content';
import { evaluateNewPageQuality } from './quality';
import type { NewPageDraftContent } from './types';

describe('Markdown pages', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'markdown-page-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const parse = (source: string, file = 'page.md') => {
    writeFileSync(join(dir, file), source);
    return parsePageContentFromFile(dir, file, '/page')!;
  };

  it('knows Markdown by its extension', () => {
    expect(['a.md', 'a/b.MD', 'a.markdown'].every(isMarkdownFile)).toBe(true);
    expect(['a.html', 'a.mdx', 'md', 'a.md.html'].some(isMarkdownFile)).toBe(false);
  });

  it('reads the title, description, heading and text', () => {
    const page = parse(
      '---\ntitle: "Roof repair: what to know"\ndescription: \'Costs & time.\'\ndraft: false\n---\n\n# Roof **repair**\n\nA first paragraph with [a link](/contact) that is long enough\nto count.\n\n- One item\n',
    );
    expect(page).toMatchObject({
      title: 'Roof repair: what to know',
      metaDescription: 'Costs & time.',
      h1: 'Roof repair',
      format: 'markdown',
      paragraphs: ['a first paragraph with a link that is long enough to count.'],
    });
    expect(page.bodyText).toBe(
      'Roof repair A first paragraph with a link that is long enough to count. One item',
    );
  });

  it.each([
    ['TOML', '+++\ntitle = "Roofs"\ndescription = "All about roofs"\n+++\n# Roofs\n'],
    ['Windows line ends', '---\r\ntitle: Roofs\r\ndescription: All about roofs\r\n---\r\n# Roofs\r\n'],
    ['a folded description', '---\ndescription: >-\n  All about\n  roofs\ntitle: Roofs\n---\n# Roofs ##\n'],
    ['a folded description at the end', '---\ntitle: Roofs\ndescription: |\n  All about\n  roofs\n---\n# Roofs\n'],
    ['a byte order mark', '\uFEFF---\ntitle: Roofs\ndescription: All about roofs\n---\n# Roofs\n'],
    ['an underlined heading', '---\ntitle: Roofs\ndescription: All about roofs\n---\nRoofs\n=====\n'],
    ['text on the next line', '---\ntitle:\n  Roofs\ndescription:\n  All about\n  roofs\n---\n# Roofs\n'],
    ['quoted names and comments', '---\n"title": "Roofs" # short\n"description": All about roofs # later\n---\n# Roofs {#roofs}\n'],
    ['TOML with comments, long text and tables', '+++\ntitle = "Roofs" # short\ndescription = """\nAll about roofs\n"""\n[params]\ntitle = "No"\n+++\n# Roofs\n'],
    ['a heading that starts with a tag', '---\ntitle: Roofs\ndescription: All about roofs\n---\n# <a id="x"></a>*Roofs*\n'],
    ['an HTML heading', '---\ntitle: Roofs\ndescription: All about roofs\n---\n<h1 class="x">Roofs</h1>\n'],
  ])('reads %s', (_, source) => {
    expect(parse(source)).toMatchObject({
      title: 'Roofs', metaDescription: 'All about roofs', h1: 'Roofs', bodyText: 'Roofs',
    });
  });

  it('reads only top-level fields of the front matter', () => {
    const page = parse('---\nseo:\n  title: Inner\nsubtitle: Other\ndescription:\n---\ntitle: Text\n');
    expect(page).toMatchObject({ title: '', metaDescription: '', h1: '' });
    expect(parse('title: Text\n\ndescription: Text\n')).toMatchObject({ title: '', metaDescription: '' });
  });

  it.each([
    'title: ""  # to do', 'title: # to do', 'title: null', 'title: ~', 'title: []', 'title: {}', 'title: "open', 'title: a: b: c',
  ])('finds no title in %j', (line) => {
    expect(parse(`---\n${line}\ndescription: x\n---\n`).title).toBe('');
  });

  it('finds no title in an empty or nested TOML field', () => {
    expect(parse('+++\ntitle = """"""\n+++\n').title).toBe('');
    expect(parse('+++\ntitle = "open\n+++\n').title).toBe('');
    expect(parse('+++\nsubtitle = "Other"\n+++\n').title).toBe('');
    expect(parse('+++\ndraft = true\n[params]\ntitle = "Inner"\n+++\n').title).toBe('');
    expect(parse('---\n---\n# Heading\n')).toMatchObject({ title: '', h1: 'Heading' });
  });

  it('decodes quotes, so the same title is recognised', () => {
    expect(parse("---\ntitle: 'It''s 2 roofs'\n---\n").title).toBe("It's 2 roofs");
    expect(parse('---\ntitle: 2027\n---\n').title).toBe('2027');
  });

  it('does not take code, a hashtag or a smaller heading for the H1', () => {
    expect(parse('```bash\n# install\n<h1>x</h1>\n```\n#roofs\n\n## Part\n').h1).toBe('');
    expect(parse('```\ncode\n```\n# After code\n').h1).toBe('After code');
    expect(parse('````\n```\n# inside\n```\n````\n').h1).toBe('');
    expect(parse('```npm i```\n\n# Real\n').h1).toBe('Real');
    expect(parse('# Learn C#\n').h1).toBe('Learn C#');
  });

  it('keeps special signs as text', () => {
    const page = parse('---\ntitle: a "b" <c> & d\ndescription: x\n---\n<https://example.com> shows more\n');
    expect(page.title).toBe('a "b" <c> & d');
    const other = parse('---\ntitle: a </title> &lt; b\ndescription: say "hi" &lt; go\n---');
    expect(other).toMatchObject({ title: 'a </title> &lt; b', metaDescription: 'say "hi" &lt; go' });
    expect(page.bodyText).toContain('shows more');
  });

  it('leaves HTML files as they were', () => {
    const page = parse('<title>T</title><h1># Not Markdown</h1><p>[a](/b)</p>', 'page.html');
    expect(page).toMatchObject({ title: 'T', h1: '# Not Markdown', bodyText: '# Not Markdown[a](/b)', format: 'html' });
  });

  it.each(['[', '![', '[a](', '[a](/b', '{{', '{% link ', ' {#a', '\u2028 ', '#', ' ', '# ', '`', '<', '"', '1', '=', '\n', '\n ', '- ', '>', '\r'])(
    'reads a long run of %j quickly',
    (part) => {
      const run = part.repeat(50_000);
      const start = Date.now();
      parse(`---\ntitle: ${run}x\ndescription: ${run}x\n---\n${run}x\n# ${run}x`);
      expect(Date.now() - start).toBeLessThan(3000);
    },
  );

  it('reads the description of a picture as the heading', () => {
    expect(parse('<h1><img src="a.png" alt="Roofs"></h1>', 'page.html').h1).toBe('Roofs');
  });

  it('knows files whose layout may supply the title', () => {
    expect(parse('<h1>{{ title }}</h1>', 'page.html').format).toBeUndefined();
    expect(parse('{% block title %}x{% endblock %}', 'page.html').format).toBeUndefined();
    expect(parse('---\ntitle: x\n---\n<p>x</p>', 'page.html').format).toBeUndefined();
    expect(parse('<h1>x</h1>', 'page.vue').format).toBeUndefined();
  });

  describe('links', () => {
    const count = (
      link: string,
      file = 'content/blog/post.md',
      target = '/s/roof',
      source = 'content/s/roof.md',
    ) => {
      mkdirSync(join(dir, dirname(file)), { recursive: true });
      writeFileSync(join(dir, file), `Text ${link} text.\n`);
      const profile = {
        pages: [
          { path: '/post', sourceFiles: [file] },
          { path: `${target.replace(/\/$/, '')}/`, sourceFiles: [source] },
        ],
        sources: { links: [], titles: [] },
      } as unknown as SeoDiscoveryProfile;
      return countInboundLinksToPath(dir, profile, target);
    };

    it.each([
      '[a](/s/roof)', '[a](/s/roof/)', '[a](/s/roof#cost)', '[a](/s/roof?x=1)', '[a](https://www.example.com/s/roof)',
      '[a](/s/roof "T (x)")', '[a [b] c](</s/roof>)', '<strong>x</strong> [a](/s/roof)', '[a][1]\n\n[1]: /s/roof\n\n',
      '[a](../s/roof.md)', '[a](/s/roof.md#cost)', '<a href="/s/roof">a</a>',
      "[a]({{ '/s/roof' | relative_url }})", '[a]({{ site.baseurl }}/s/roof)', '[a]({{ site.url }}/s/roof)', '[a]({% link content/s/roof.md %})',
      '[a]({{< ref "/s/roof" >}})', '[a]({{% relref "../s/roof.md" %}})',
    ])('counts %s', (link) => {
      expect(count(link)).toBe(1);
    });

    it.each([
      '[a](/s/roofs)', '[a](/s)', '[a](roof.md)', '[a](/roof.md.html)', '[a](/other/roof.md)', '[a](#roof)',
      '`[a](/s/roof)`', '[a](post.md)', 'x',
    ])('does not count %s', (link) => {
      expect(count(link)).toBe(0);
    });

    it.each([
      ['[a](/s/toîture)', '/s/toîture', 'content/s/roof.md'],
      ['[a](/s/toîture)', '/s/to%C3%AEture', 'content/s/roof.md'],
      ['[a](/s/a&b)', '/s/a&b', 'content/s/roof.md'],
      ['[a](../s/toîture.md)', '/s/roof', 'content/s/toîture.md'],
      ['[a](<../s/roof repair.md>)', '/s/roof', 'content/s/roof repair.md'],
      ['[a](/s/100%)', '/s/100%', 'content/s/roof.md'],
    ])('counts %s as a link to %s', (link, target, source) => {
      expect(count(link, 'content/blog/post.md', target, source)).toBe(1);
    });

    it('works for HTML and for an address that ends in a slash', () => {
      expect(count('<a href="/s/roof#x">a</a>', 'post.html', '/s/roof/')).toBe(1);
      expect(count('[a](/s/roof)', 'post.html')).toBe(0);
      expect(count('[a](/)', 'post.md', '/')).toBe(1);
      expect(count('[a](#top)', 'post.md', '/')).toBe(0);
      expect(count('<a href="/index.html">a</a>', 'post.html', '/s', 's/index.html')).toBe(0);
    });
  });
});

describe('title and heading of a new page', () => {
  const page = (overrides: Partial<NewPageDraftContent>): NewPageDraftContent => ({
    pagePath: '/new', title: 'New', metaDescription: 'About it', h1: 'New', bodyText: 'new text here for you',
    bodyWordCount: 320, paragraphs: [], format: 'html', ...overrides,
  });
  const check = (draft: Partial<NewPageDraftContent>, existing: Partial<NewPageDraftContent>[] = []) =>
    evaluateNewPageQuality({
      draft: page(draft), sitemapIncludesPage: true, inboundLinkCount: 2,
      existingPages: existing.map((row) =>
        page({ pagePath: '/old', title: 'Old', h1: 'Old', bodyText: 'a quite different old page', ...row }),
      ),
    });
  const refused = { ok: false, reason: 'word_count' };
  const md = { format: 'markdown' as const };
  const noHeading = { ...md, h1: '' };

  it('are both required in HTML and Markdown', () => {
    for (const format of ['html', 'markdown'] as const) {
      expect(check({ format })).toEqual({ ok: true });
      expect(check({ format, title: '' })).toEqual(refused);
      expect(check({ format, h1: '' })).toEqual(refused);
    }
  });

  it('are not required where a layout can supply them, unlike the description', () => {
    expect(check({ format: undefined, title: '', h1: '' })).toEqual({ ok: true });
    expect(check({ format: undefined, metaDescription: ' ' })).toEqual(refused);
  });

  it('lets the title be the heading only when most Markdown pages do so', () => {
    expect(check(noHeading, [noHeading])).toEqual({ ok: true });
    expect(check(noHeading, [noHeading, noHeading, md])).toEqual({ ok: true });
    expect(check(noHeading, [noHeading, md])).toEqual(refused);
    expect(check(noHeading, [md])).toEqual(refused);
    expect(check(noHeading, [{ ...noHeading, title: '' }])).toEqual(refused);
    expect(check(noHeading, [{ h1: '' }])).toEqual(refused);
    expect(check({ h1: '' }, [noHeading])).toEqual(refused);
  });

  it('compares the headings that readers see', () => {
    const duplicate = { ok: false, reason: 'duplicate_h1' };
    expect(check(md, [{ h1: 'New' }])).toEqual(duplicate);
    expect(check(noHeading, [noHeading, { h1: 'New' }])).toEqual(duplicate);
    expect(check({ ...md, h1: 'Old' }, [noHeading])).toEqual(duplicate);
    expect(check({ format: undefined, h1: '' }, [{ h1: '', format: undefined }])).toEqual({ ok: true });
  });
});
