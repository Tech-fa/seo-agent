import { detectsCanonicalRemovedOrChanged } from './detectors';

const A = '<link rel="canonical" href="https://a.example/">';
const B = '<link rel="canonical" href="https://b.example/">';

/** The diff of one file, as git writes it. */
function fileDiff(path: string, ...lines: string[]): string {
  return [
    `diff --git a/${path} b/${path}`,
    'index 1111111..2222222 100644',
    `--- a/${path}`,
    `+++ b/${path}`,
    '@@ -1,4 +1,4 @@',
    ...lines,
  ].join('\n');
}

const refuses = (...lines: string[]) =>
  detectsCanonicalRemovedOrChanged(fileDiff('index.html', ...lines));

describe('guard rule for canonicals', () => {
  it.each([
    ['a change on adjacent lines', [' <head>', `-${A}`, `+${B}`]],
    ['a change with other lines in between', [`-${A}`, '-<title>Old</title>', '+<title>New</title>', `+${B}`]],
    ['a removal', [' <head>', `-${A}`, ' </head>']],
    ['a removal by commenting out', [`-${A}`, `+<!-- ${A} -->`]],
    ['a removal by a comment that ends further down', ['+<!--', ` ${A}`]],
    ['a removal while another one is added', [`-${A}`, ' <title>x</title>', `+${B}`]],
    ['another address in a tag over several lines', [' <link', '   rel="canonical"', '-  href="/a"', '+  href="/b"', ' >']],
    ['another kind of link', [`-${A}`, `+${A.replace('canonical', 'alternate')}`]],
    ['a missing address', [`-${A}`, '+<link rel="canonical">']],
    ['the address first in the tag', ['-<link href="/a" rel="canonical">', '+<link href="/b" rel="canonical">']],
    ['a tag without quotes', ['-<LINK REL=canonical HREF=/a>', '+<LINK REL=canonical HREF=/b>']],
    ['an address from a variable', ['-<link rel="canonical" :href="pageUrl">', '+<link rel="canonical" :href="homeUrl">']],
    ['an object', ["-link: [{ rel: 'canonical', href: '/a' }]", "+link: [{ rel: 'canonical', href: '/b' }]"]],
    ['an object with a template', ["-{ rel: 'canonical', href: `${base}/a` }", "+{ rel: 'canonical', href: `${base}/b` }"]],
    ['a property', ["-alternates: { canonical: '/a' },", "+alternates: { canonical: '/b' },"]],
    ['a variable', ["-const canonicalUrl = '/a';", "+const canonicalUrl = '/b';"]],
    ['a variable with a type', ['-const canonical: string = a;', '+const canonical: string = b;']],
    ['a function call', ["-setCanonical('/a');", "+setCanonical('/b');"]],
    ['a computed attribute', ["-<link rel=\"canonical\" href={isHome ? '/' : '/a'}>", "+<link rel=\"canonical\" href={isHome ? '/' : '/b'}>"]],
    ['a computed property', ["-canonical: base + '/a',", "+canonical: base + '/b',"]],
    ['a computed address in an object', ["-{ rel: 'canonical', href: base + '/a' }", "+{ rel: 'canonical', href: base + '/b' }"]],
    ['a computed variable', ['-const canonical = computed(() => a(route.path));', '+const canonical = computed(() => a(route.name));']],
    ['an attribute of a component', ['-<Seo canonical="/a" title="x">', '+<Seo canonical="/b" title="x">']],
    ['JSON', ['-{"canonical":"/a"}', '+{"canonical":"/b"}']],
    ['a tag that began further up', ['   rel="canonical"', '-  href="/a"', '+  href="/b"', ' >']],
    ['a tag that ends further down', ['-<link rel="canonical"', '-  href="/a"', '@@ -80,1 +78,1 @@', ' >']],
    ['PHP', ['-<link rel="canonical" href="<?php echo $a; ?>">', '+<link rel="canonical" href="<?php echo $b; ?>">']],
    ['PHP with the address first', ['-<link href="<?= $a->url ?>" rel="canonical">']],
    ['PHP arrays', ["-'canonical' => $a,", "+'canonical' => $b,"]],
    ['Blade', ["-<link rel=\"canonical\" href=\"{{ $page->url ?? '/a' }}\">", "+<link rel=\"canonical\" href=\"{{ $page->url ?? '/b' }}\">"]],
    ['a Blade section', ["-@section('canonical', '/a')", "+@section('canonical', '/b')"]],
    ['a Jinja block', ['-{% block canonical %}/a{% endblock %}', '+{% block canonical %}/b{% endblock %}']],
    ['quotes in quotes', ['-<link rel="canonical" href="{{ url_for("a", x=1) }}">', '+<link rel="canonical" href="{{ url_for("a", x=2) }}">']],
    ['a comparison in JSX', ["-<link rel=\"canonical\" href={n > 1 ? '/x' : '/a'} />", "+<link rel=\"canonical\" href={n > 1 ? '/x' : '/b'} />"]],
    ['a JSX tag over several lines', ['   <link', '     rel="canonical"', '-    href={a}', '+    href={b}', '   />']],
    ['Angular', ['-<link rel="canonical" [href]="a">', '+<link rel="canonical" [href]="b">']],
    ['Svelte', ['-<link rel="canonical" href={base}/a>', '+<link rel="canonical" href={base}/b>']],
    ['Pug', ['-link(rel="canonical" href="/a")', '+link(rel="canonical" href="/b")']],
    ['an attribute that only ends in href', ['-<link rel="canonical" data-href="z" href="/a">', '+<link rel="canonical" data-href="z" href="/b">']],
    ['front matter', ['-canonical-url: /a', '+canonical-url: /b']],
    ['a call with more arguments', ["-canonical: buildUrl(locale, '/a'),", "+canonical: buildUrl(locale, '/b'),"]],
    ['a call in an object', ["-{ rel: 'canonical', href: url({ p: '/a' }) }", "+{ rel: 'canonical', href: url({ p: '/b' }) }"]],
    ['a change of the element in a script', ["-link.setAttribute('rel', 'canonical');"]],
    ['a removal by a code comment', ["-canonical: '/a',", "+// canonical: '/a',"]],
    ['a removal by a JSX comment over several lines', [`-${A}`, '+{/*', `+${A}`, '+*/}']],
    ['a removal by a Blade comment', [`-${A}`, `+{{-- ${A} --}}`]],
    ['a removal by a Liquid comment', [`-${A}`, `+{% comment %}${A}{% endcomment %}`]],
    ['a removal next to a type with a star', [`-<input accept="image/*">${A}<style>/* x */</style>`, '+<input accept="image/*"><style>/* x */</style>']],
    ['a removal while a variable has the address', [`-${A}`, "+const canonical = 'https://a.example/';"]],
    ['a removal while another attribute has the address', [`-${A}`, '+<link data-rel="canonical" href="https://a.example/">']],
    ['another kind that begins the same', [`-${A}`, `+${A.replace('canonical', 'canonical-old')}`]],
    ['a property that may replace the address', ['-<link rel="canonical" href="/a" />', '+<link rel="canonical" href="/a" {...props} />']],
    ['a second address in the tag', ['-<link rel="canonical" href="/a">', '+<link rel="canonical" href="/a" :href="b">']],
    ['a bound address', ['-<link rel="canonical" href="b/c">', '+<link rel="canonical" :href="b/c">']],
    ['a value that is now a name', ["-<link rel=\"canonical\" href={url(page)} />", "+<link rel=\"canonical\" href={url('page')} />"]],
    ['an object over several lines', [' {', "   rel: 'canonical',", "-  href: '/a',", "+  href: '/b',", '   attrs: { x: 1 },', ' }']],
    ['an object that began further up', ["   rel: 'canonical',", "-  href: '/a',", "+  href: '/b',", ' }']],
    ['a value over several lines', [' canonical: isHome', "   ? '/'", "-  : '/a',", "+  : '/b',"]],
    ['a call over several lines', [' const canonical = url(', '-  a,', '+  b,', ' );']],
    ['TOML', ['-canonical = "/a"', '+canonical = "/b"']],
    ['another name for the property', ["-canonical: '/a',", "+oldCanonical: '/a',"]],
    ['a comment instead of a tag below a Svelte block', ['-{#if x}', '-<b/>', '-{/if}', `-${A}`, `+<!-- ${A} -->`]],
    ['an address next to an apostrophe', ["-{ title: \"Joe's\", alternates: { canonical: '/a' } }", "+{ title: \"Joe's\", alternates: { canonical: '/b' } }"]],
    ['a removal of a component with another name', ['-<HeadLink rel="canonical" href="/a" />']],
    ['a swap with the address in a comment', [`-<!-- ${B} -->`, `-${A}`, `+${B}`, `+<!-- ${A} -->`]],
    ['an address that a script sets', [' if (i < 3) {', "   link.rel = 'canonical';", "-  link.href = origin + '/a';", "+  link.href = origin + '/b';", ' }']],
    ['a template that is now text', ['-<link rel="canonical" href={`${b}/a`} />', "+<link rel=\"canonical\" href={'${b}/a'} />"]],
    ['a template without quotes', ['-<link rel="canonical" href=<?= $a ?>>', '+<link rel="canonical" href=<?= $b ?>>']],
    ['a template with quotes and spaces', ['-<link rel="canonical" href="{{ "a b" }}">', '+<link rel="canonical" href="{{ "a c" }}">']],
    ['a value below its key', [' canonical:', '-  href: /a', '+  href: /b']],
    ['PHP with quotes and spaces', ['-<link rel="canonical" href="<?= "a b" ?>">', '+<link rel="canonical" href="<?= "a c" ?>">']],
    ['a name that is now text', ['-<Seo canonical={home} />', '+<Seo canonical="home" />']],
    ['a sum over two lines', [' canonical: base +', "-  '/a',", "+  '/b',"]],
    ['a value on the next line', [' canonical:', "-  '/a',", "+  '/b',"]],
    ['PHP next to the address', ['-<link rel="canonical" <?= $a ?> href="/a">', '+<link rel="canonical" <?= $b ?> href="/a">']],
    ['a template next to the address', ['-<link rel="canonical" {{ a }} href="/a">', '+<link rel="canonical" {{ b }} href="/a">']],
    ['a removal by a Jinja comment', [`-${A}`, `+{# ${A} #}`]],
    ['a tag with > in quotes', ['-<link rel="canonical" title="a > b" href="<?= $a ?>">', '+<link rel="canonical" title="a > b" href="<?= $b ?>">']],
    ['a tag with > in code', ['-<link rel="canonical" <?= $x ?> href="{{ a }}">', '+<link rel="canonical" <?= $x ?> href="{{ b }}">']],
    ['an address that begins the same', ["-canonical: '/a' + x,", "+canonical: '/a' + y,"]],
    ['a call with a variable', ['-setCanonical(a);', '+setCanonical(b);']],
    ['a removal by a JSX comment', [`-${A}`, `+{/* ${A} */}`]],
    ['a change below a script with a comment mark', [" <script>const mark = '<!--';</script>", `-${A}`, `+${B}`]],
    ['a header with more parts', ['-  Link: </a>; title="z"; rel="canonical"', '+  Link: </b>; title="z"; rel="canonical"']],
    ['a header', ['-  Link: </a>; rel="canonical"', '+  Link: </b>; rel="canonical"']],
    ['two pages that swap their addresses', [`-${A}`, `-${B}`, `+${B}`, `+${A}`]],
    ['one of two equal ones that goes', [`-${A}`, ` ${A}`]],
  ])('refuses %s', (_what, lines) => {
    expect(refuses(...lines)).toBe(true);
  });

  it.each([
    ['other indentation', [`-${A}`, `+    ${A}`]],
    ['another way to close the tag', [`-${A}`, `+${A.replace('>', ' />')}`]],
    ['other quotes', [`-${A}`, `+${A.replaceAll('"', "'")}`]],
    ['Windows line ends', [`-${A}`, `+${A}\r`]],
    ['a tag now over several lines', [`-${A}`, '+<link', '+  rel="canonical"', '+  href="https://a.example/"', '+>']],
    ['another title on the same line', [`-<title>Old</title>${A}`, `+<title>New</title>${A}`]],
    ['another title in the same component', ['-<Seo canonical="/a" title="x">', '+<Seo canonical="/a" title="y">']],
    ['another language next to the property', ["-{ canonical: '/a', languages: 'de' }", "+{ canonical: '/a', languages: 'fr' }"]],
    ['a move within the file', [`-${A}`, ' <title>x</title>', '@@ -80,2 +80,3 @@', ' <meta>', `+${A}`]],
    ['a first canonical', [' <head>', `+${A}`]],
    ['a text about canonicals', ['-<p>A canonical tag helps (a lot).</p>', '+<p>A canonical tag helps.</p>']],
    ['another title of an article', ['-<title>Canonical: old guide</title>', '+<title>Canonical: new guide</title>']],
    ['another heading', ['-## What is a canonical: basics', '+## What is a canonical: more']],
    ['another headline in JSON-LD', ['-{"headline":"Canonical: old"}', '+{"headline":"Canonical: new"}']],
    ['other code that only asks', ['-if (isCanonical(page) && canonical === url) {', '+if (isCanonical(page)) {']],
    ['another type', ['-canonical: string;', '+canonical?: string;']],
    ['a plain address in braces', ['-<link rel="canonical" href="/a" />', '+<link rel="canonical" href={"/a"} />']],
    ['an escaped address', ['-<link rel="canonical" href="/?a=1&b=2">', '+<link rel="canonical" href="/?a=1&amp;b=2">']],
    ['another title above an object with a function', [' useHead({', "-  title: 'Old',", "+  title: 'New',", "   link: [{ rel: 'canonical', href: () => `${s}/a` }],", ' })']],
    ['another title next to a computed address', ['-<Seo title="Old" canonical={`${base}/a`} />', '+<Seo title="New" canonical={`${base}/a`} />']],
    ['another title in the same metadata', ["-export const metadata = { title: 'Old', alternates: { canonical: `${b}/a` } };", "+export const metadata = { title: 'New', alternates: { canonical: `${b}/a` } };"]],
    ['a call that is split over lines', ["-canonical: url(a, '/b'),", '+canonical: url(', '+  a,', "+  '/b',", '+),']],
    ['a sentence about rel=canonical', ['-<p>Use rel=canonical on dupes.</p>', '+<p>Use rel=canonical on duplicates.</p>']],
    ['a sentence that begins with the word', ['-Canonical: the main URL.', '+Canonical: the chosen URL.']],
    ['a description with the word', ['-description: "Hreflang, canonical: how"', '+description: "Hreflang, canonical: how to"']],
    ['an escaped code sample', ['-<pre>&lt;link rel="canonical" href="/a"&gt;</pre>', '+<pre>&lt;link rel="canonical" href="/b"&gt;</pre>']],
    ['another comment line', ['-// canonical: keep it', '+// canonical = keep it']],
    ['a comment elsewhere', [` ${A}`, '+<!-- social tags -->', ' <meta>']],
    ['a path in a headers file', [' /*', '   Link: </a>; rel="canonical"', '-  X-Test: 1', '+  X-Test: 2']],
    ['another attribute that ends in href', ['-<link rel="canonical" data-href="y" href="/a">', '+<link rel="canonical" data-href="z" href="/a">']],
    ['another title after a call', ["-{ canonical: url(a), title: 'x' }", "+{ canonical: url(a), title: 'y' }"]],
    ['another link in Pug', ['-a(href="/x") Old', '+a(href="/y") New', ' link(rel="canonical" href="/a")']],
    ['a sentence without tags', ['-Use rel=canonical on dupes.', '+Use rel=canonical on duplicates.']],
    ['a sentence with a marked word', ['-<p>Use <code>rel="canonical"</code> on dupes.</p>', '+<p>Set <code>rel="canonical"</code> on dupes.</p>']],
    ['an escaped code sample over several lines', [' <pre>', '-&lt;link rel="canonical" href="/a"&gt;', '+&lt;link rel="canonical" href="/b"&gt;', ' </pre>']],
    ['another variable in a comment line', ["-// const canonical = '/a';", "+// const canonical = '/b';"]],
    ['another tag in a comment line', [`-// ${A}`, `+// ${B}`]],
    ['a new field for images above', ['+<input accept="image/*">', ` ${A}`]],
    ['a new path in a headers file', ['+/*', '+  X-Test: 1', ' /page', '   Link: </a>; rel="canonical"']],
    ['a new Svelte block above', ['+{#if desc}', '+  <meta name="description" content={desc}>', '+{/if}', ' <link rel="canonical" href={url}>']],
    ['an apostrophe in the title', ["-{ title: \"Our story\", alternates: { canonical: '/a' } }", "+{ title: \"Joe's story\", alternates: { canonical: '/a' } }"]],
    ['a longer title in a long line', [`-{"text":"${'x'.repeat(1_200)}","title":"a","canonical":"/a"}`, `+{"text":"${'x'.repeat(1_200)}","title":"${'b'.repeat(30)}","canonical":"/a"}`]],
    ['a longer title before the point where a long line is cut', [`-{"title":"a","text":"${'x'.repeat(975)}","canonical":"/a"}`, `+{"title":"${'b'.repeat(30)}","text":"${'x'.repeat(975)}","canonical":"/a"}`]],
    ['a title below an empty address', [' canonical:', '-title: Old', '+title: New']],
    ['another attribute next to a template', ['-<link rel="canonical" href="<?= $u ?>">', '+<link rel="canonical" href="<?= $u ?>" data-x="1">']],
    ['the long form of a bound address', ['-<link rel="canonical" :href="u">', '+<link rel="canonical" v-bind:href="u">']],
    ['a comment that is taken away', [`-<!-- ${A} -->`, `+${A}`]],
    ['another class around a marked word', ['-<p class="a">Use rel="canonical" here</p>', '+<p class="b">Use rel="canonical" here</p>']],
    ['another object with a link', ["-{ rel: 'icon', href: '/a' }", "+{ rel: 'icon', href: '/b' }"]],
    ['another description next to a computed address', ['-<Seo canonical={url} text="a" />', '+<Seo canonical={url} text="b" />']],
    ['another property in the same object', ["-{ rel: 'canonical', href: '/a', id: 'x' }", "+{ rel: 'canonical', href: '/a', id: 'y' }"]],
    ['another part of the same header', ['-  Link: </a>; rel="canonical", </b.css>; rel=preload', '+  Link: </a>; rel="canonical", </c.css>; rel=preload']],
    ['a text below a comment that began before', [' <!-- old', ` ${A}`, '-<p>a</p>', '+<p>b</p>']],
    ['a text in another part of the file', [' <link rel="canonical"', '@@ -80,1 +80,1 @@', '-text a', '+text b']],
    ['another link next to it', [` ${A}`, '-<link rel="icon" href="/a.png">', '+<link rel="icon" href="/b.png">']],
  ])('allows %s', (_what, lines) => {
    expect(refuses(...lines)).toBe(false);
  });

  it('allows another code sample in an article', () => {
    const diff = fileDiff('post.md', `-Use \`${A}\` or canonical="/a".`, `+Use \`${B}\` or canonical="/b".`);

    expect(detectsCanonicalRemovedOrChanged(diff)).toBe(false);
  });

  it.each([
    ['a link tag in the text', [`-${A}`, `+${B}`]],
    ['a removed link tag in the text', [`-${A}`]],
    ['a link tag that becomes a code sample', [`-${A}`, `+\`${A}\``]],
    ['a link tag below the end of a code sample', [' ```', `-${A}`, `+${B}`, ' ```html']],
    ['a link tag after a code sample', [' ```html', ' <p>', ' ```', `-${A}`, `+${B}`]],
    ['a link in front matter', [' head:', '   - - link', '     - rel: canonical', '-      href: /a', '+      href: /b']],
    ['a link in front matter with the address first', [' link:', '-  - href: /a', '+  - href: /b', '     rel: canonical']],
    ['a removed link in front matter', [' link:', '-  - rel: canonical', '-    href: /a']],
    ['a link in front matter on one line', ['-head: [[link, { rel: canonical, href: /a }]]', '+head: [[link, { rel: canonical, href: /b }]]']],
  ])('refuses %s of a Markdown page', (_what, lines) => {
    expect(detectsCanonicalRemovedOrChanged(fileDiff('post.md', ...lines))).toBe(true);
  });

  it.each([
    ['another link in a code block', [' ```html', `-${A}`, `+${B}`, ' ```']],
    ['another link in a code block that goes on', [' ~~~html', `-${A}`, `+${B}`]],
    ['another sentence', ['-Use rel="canonical" on dupes.', '+Use rel="canonical" on duplicates.']],
    ['another title above a link in front matter', ['-title: Old', '+title: New', ' head:', '   - - link', '     - rel: canonical']],
    ['another entry next to a link in front matter', [' link:', '   - rel: canonical', '     href: /a', '-  - rel: icon', '-    href: /x', '+  - rel: icon', '+    href: /y']],
    ['other indentation in front matter', [' link:', '-  - rel: canonical', '-    href: /a', '+    - rel: canonical', '+      href: /a']],
  ])('allows %s of a Markdown page', (_what, lines) => {
    expect(detectsCanonicalRemovedOrChanged(fileDiff('post.md', ...lines))).toBe(false);
  });

  it.each([': /', ' = "/'])('refuses another address in the front matter of an article after %s', (code) => {
    const diff = fileDiff('post.md', `-canonical${code}a"`, `+canonical${code}b"`);

    expect(detectsCanonicalRemovedOrChanged(diff)).toBe(true);
  });

  it.each([
    ['names without spaces', 'canonical'.repeat(20_000)],
    ['spaces after rel', `<link rel=${' '.repeat(200_000)}`],
    ['many tags that never end', '<link rel="canonical" '.repeat(10_000)],
    ['many other tags that never end', '<link '.repeat(40_000)],
    ['many open values', 'canonical={'.repeat(20_000)],
    ['many comments', '{#canonical=/#}'.repeat(100_000)],
    ['many open comments', '<!-- '.repeat(50_000)],
    ['many braces', '{ canonical: {'.repeat(15_000)],
  ])('stays quick with %s', (_what, text) => {
    const start = Date.now();

    refuses(`-${text}`, `+${text}`, ' canonical');

    expect(Date.now() - start).toBeLessThan(2_000);
  });

  it.each([
    ['open code marks', '`'.repeat(200_000)],
    ['many open code marks', '`a '.repeat(70_000)],
    ['many open code blocks', '```a\n'.repeat(40_000)],
    ['many links in front matter', '  - rel: canonical\n'.repeat(5_000)],
  ])('stays quick with %s in Markdown', (_what, text) => {
    const start = Date.now();

    detectsCanonicalRemovedOrChanged(fileDiff('post.md', ...text.split('\n').map((line) => `+${line}`), ' canonical'));

    expect(Date.now() - start).toBeLessThan(2_000);
  });

  it('refuses a move to another file', () => {
    const diff = [fileDiff('a.html', `-${A}`), fileDiff('b.html', `+${A}`)].join('\n');

    expect(detectsCanonicalRemovedOrChanged(diff)).toBe(true);
  });

  it('reads a removed line that looks like the head of a file', () => {
    expect(refuses(`---- ${A}`)).toBe(true);
  });
});
