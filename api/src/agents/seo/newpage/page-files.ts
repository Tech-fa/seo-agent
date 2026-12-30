import type { SeoDiscoveryProfile } from '../profile.types';
import { readPageBlocks } from './page-blocks';

const HTML_LIKE = /\.(?:html?|vue|svelte|astro|php|njk|liquid|hbs|ejs|erb|twig)$/i;
const MARKDOWN = /\.(?:md|markdown)$/i;
/** Page languages that these checks cannot read. */
const OTHER_PAGE_LANGUAGE = /\.(?:pug|jade|haml|slim|mustache|cshtml|jsp|aspx?|rst|adoc|textile)$/i;
/** Code and data that can hold page text, but not in a form these checks can read. */
const CODE_OR_DATA = /\.(?:[cm]?[jt]sx?|mdx|json|ya?ml|toml|csv)$/i;
const ALWAYS_DYNAMIC = /\.(?:svelte|astro|php)$/i;
/** Expressions, bound attributes, and components that are given text. */
const TEMPLATE_CODE =
  /\{\{|\{%|<%|\sv-(?:for|html|text|bind)\b|\s:[\w-]+=|<(?:[A-Z]\w*|[a-z]+-[\w-]+)\s[^<>]{0,500}=/;
/** Files that hold a whole page as code, by the usual folder conventions. */
const CODE_PAGE =
  /(?:^|\/)(?:(?:pages|views|routes)\/(?:.*\/)?[^_/][^/]*\.[jt]sx|app\/(?:.*\/)?page\.[jt]sx?|(?:pages|content|posts|blog)\/(?:.*\/)?[^_/][^/]*\.(?:mdx|pug|jade|haml|slim|mustache|cshtml|jsp|aspx?|rst|adoc|textile))$/i;
const PART_OR_TEST =
  /(?:^|\/)(?:components?|partials?|includes?|layouts?|__tests__|tests?)\/|\.(?:spec|test|stories)\.[^/]+$/i;

function escapeAttribute(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

/** A field of the front matter, without the quotes around it. */
function frontMatterField(matter: string, name: string): string {
  const line = matter.split(/\r?\n/).find((row) => row.startsWith(`${name}:`)) ?? '';
  return line.slice(name.length + 1).trim().replace(/^(["'])(.*)\1$/, '$2');
}

/** Enough of Markdown to tell headings, quotes, photos and paragraphs apart. */
function markdownToHtml(source: string): string {
  let title = '';
  let description = '';
  const body = source.replace(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/, (_, matter: string) => {
    title = frontMatterField(matter, 'title');
    description = frontMatterField(matter, 'description');
    return '';
  });
  const blocks = body
    .replace(/!\[([^[\]\n]*)\]\(([^()\s]*)[^()\n]*\)/g, (_, alt: string, src: string) =>
      `<img alt="${escapeAttribute(alt)}" src="${escapeAttribute(src)}">`,
    )
    .replace(/\[([^[\]\n]*)\]\([^()\n]*\)/g, '$1')
    .replace(/[*_]{2}/g, '')
    // A heading is one line, so what follows is a block of its own.
    .replace(/^#{1,6}[ \t].*$/gm, '$&\n')
    .split(/\r?\n(?:\s*\r?\n)+|\r?\n(?=\s*(?:#{1,6}\s|[-*+]\s|\d+\.\s|\|))/)
    .map((block) => {
      const text = block.trim();
      const heading = /^(#{1,6})\s+(.*)$/s.exec(text);
      if (heading) {
        const level = heading[1]!.length;
        return `<h${level}>${heading[2]}</h${level}>`;
      }
      if (text.startsWith('>')) {
        return `<blockquote>${text.replace(/^>\s?/gm, '')}</blockquote>`;
      }
      return `<p>${text.replace(/^[-*+]\s+/, '').replace(/\|/g, ' ')}</p>`;
    });
  const meta = `<meta name="description" content="${escapeAttribute(description)}">`;
  return `<title>${title}</title>${meta}${blocks.join('\n')}`;
}

/** The file as HTML, or null when its text cannot be told apart from code. */
export function toPageHtml(file: string, source: string): string | null {
  if (HTML_LIKE.test(file)) {
    return source;
  }
  return MARKDOWN.test(file) ? markdownToHtml(source) : null;
}

/** True when a reader may see text from this file that the checks cannot. */
export function hasUncheckedText(file: string, source: string): boolean {
  return (
    CODE_OR_DATA.test(file) ||
    OTHER_PAGE_LANGUAGE.test(file) ||
    ALWAYS_DYNAMIC.test(file) ||
    ((HTML_LIKE.test(file) || MARKDOWN.test(file)) && TEMPLATE_CODE.test(source))
  );
}

/** Is this file a page of the site, rather than a part, a style or data? */
export function isPageFile(
  file: string,
  source: string,
  profile: SeoDiscoveryProfile | null,
): boolean {
  if (profile?.pages.some((page) => page.sourceFiles.includes(file))) {
    return true;
  }
  if (PART_OR_TEST.test(file)) {
    return false;
  }
  if (CODE_PAGE.test(file)) {
    return true;
  }
  const html = toPageHtml(file, source);
  if (html === null) {
    return false;
  }
  const page = readPageBlocks(html);
  return page.title !== '' || page.h1 !== '';
}
