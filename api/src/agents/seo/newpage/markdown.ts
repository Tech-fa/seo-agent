import { load } from 'js-yaml';
import MarkdownIt from 'markdown-it';

const parser = new MarkdownIt({ html: true });
const MARKDOWN_FILE = /\.(?:md|markdown)$/i;
const FRONT_MATTER = /^(---|\+\+\+)[ \t]*\n([\s\S]*?)\n\1[ \t]*(?:\n|$)/;

interface PageFields {
  title: string;
  description: string;
}

export function isMarkdownFile(path: string): boolean {
  return MARKDOWN_FILE.test(path);
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
}

/** Only real text counts: `title: null` or a list is no title. */
function asText(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number'
    ? String(value).replace(/\s+/g, ' ').trim()
    : '';
}

function yamlFields(matter: string): PageFields {
  let data: unknown;
  try {
    data = load(matter);
  } catch {
    data = null;
  }
  const row = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  return { title: asText(row.title), description: asText(row.description) };
}

/** Text fields above the first table of a TOML front matter, as Hugo writes them. */
function tomlFields(matter: string): PageFields {
  const table = matter.search(/^[ \t]*\[/m);
  const top = table === -1 ? matter : matter.slice(0, table);
  const field = (name: string): string => {
    const start = new RegExp(`^${name}[ \\t]*=[ \\t]*`, 'm').exec(top);
    const value = start ? top.slice(start.index + start[0].length) : '';
    const quote = /^(?:"""|'''|"|')/.exec(value)?.[0];
    const end = quote ? value.indexOf(quote, quote.length) : -1;
    return quote && end !== -1 ? asText(value.slice(quote.length, end)) : '';
  };
  return { title: field('title'), description: field('description') };
}

/** Jekyll and Hugo build internal links with template code; keep the address in it. */
function resolveTemplateLinks(text: string): string {
  return text
    .replace(/\{\{[<%] {0,9}(?:rel)?ref {1,9}["']([^"'\n]{1,500})["'] {0,9}[%>]\}\}/g, '$1')
    .replace(/\{% {0,9}(?:link|post_url) {1,9}([^\s%]{1,500}) {0,9}%\}/g, '/$1')
    .replace(
      /\{\{ {0,9}["']([^"'\n]{1,500})["'] {0,9}\| {0,9}(?:relative_url|absolute_url|url) {0,9}\}\}/g,
      '$1',
    )
    .replace(/\{\{ {0,9}site\.(?:baseurl|url) {0,9}\}\}/g, '');
}

/** A Markdown page as HTML with its title and description, for the page checks only. */
export function markdownToHtml(source: string): string {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const front = FRONT_MATTER.exec(text);
  const matter = front?.[2] ?? '';
  const { title, description } =
    front?.[1] === '+++' ? tomlFields(matter) : yamlFields(matter);
  const body = text
    .slice(front?.[0].length ?? 0)
    // "# Roofs {#roofs}" names the anchor of the heading.
    .replace(/ \{#[\w-]{1,100}\}[ \t]*$/gm, '');
  return `<html><head><title>${escapeHtml(title)}</title><meta name="description" content="${escapeHtml(description)}"></head><body>${parser.render(resolveTemplateLinks(body))}</body></html>`;
}
