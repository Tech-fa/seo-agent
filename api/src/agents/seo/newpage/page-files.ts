import type { SeoDiscoveryProfile } from '../profile.types';
import { isMarkdownFile, markdownToHtml } from './markdown';
import { readPageBlocks } from './page-blocks';

const HTML_LIKE = /\.(?:html?|vue|svelte|astro|php|njk|liquid|hbs|ejs|erb|twig)$/i;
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

/** The file as HTML, or null when its text cannot be told apart from code. */
export function toPageHtml(file: string, source: string): string | null {
  if (HTML_LIKE.test(file)) {
    return source;
  }
  return isMarkdownFile(file) ? markdownToHtml(source) : null;
}

/** True when a reader may see text from this file that the checks cannot. */
export function hasUncheckedText(file: string, source: string): boolean {
  return (
    CODE_OR_DATA.test(file) ||
    OTHER_PAGE_LANGUAGE.test(file) ||
    ALWAYS_DYNAMIC.test(file) ||
    ((HTML_LIKE.test(file) || isMarkdownFile(file)) && TEMPLATE_CODE.test(source))
  );
}

/** Can a file with this path hold a page, going by its name only? */
export function hasPageFileName(file: string): boolean {
  return (
    !PART_OR_TEST.test(file) &&
    (CODE_PAGE.test(file) || HTML_LIKE.test(file) || isMarkdownFile(file))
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
