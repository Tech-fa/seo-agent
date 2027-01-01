import { readFileSync, existsSync } from 'node:fs';
import { join, posix } from 'node:path';
import * as cheerio from 'cheerio';
import type { SeoDiscoveryProfile } from '../profile.types';
import { pageRankKey } from '../onpage/evidence';
import { isMarkdownFile, markdownToHtml } from './markdown';
import type { NewPageDraftContent } from './types';
import { countWords, normalizeParagraph } from './tokens';

function extractFromHtml(html: string): Omit<NewPageDraftContent, 'pagePath' | 'format'> {
  const $ = cheerio.load(html);
  const title = $('title').first().text().trim();
  const metaDescription =
    $('meta[name="description"]').attr('content')?.trim() ?? '';
  const heading = $('h1').first();
  const h1 = heading.text().trim() || (heading.find('img').attr('alt')?.trim() ?? '');
  const bodyText = $('body').text().replace(/\s+/g, ' ').trim();
  const paragraphs: string[] = [];
  $('p').each((_, el) => {
    const p = normalizeParagraph($(el).text());
    if (p.length > 40) {
      paragraphs.push(p);
    }
  });
  if (paragraphs.length === 0 && bodyText) {
    paragraphs.push(normalizeParagraph(bodyText));
  }
  return {
    title,
    metaDescription,
    h1,
    bodyText,
    bodyWordCount: countWords(bodyText),
    paragraphs,
  };
}

/** The file as HTML, so Markdown pages go through the same checks. */
function readPageHtml(workspacePath: string, relativePath: string): string | null {
  const full = join(workspacePath, relativePath);
  if (!existsSync(full)) {
    return null;
  }
  const source = readFileSync(full, 'utf8');
  return isMarkdownFile(relativePath) ? markdownToHtml(source) : source;
}

function pageFormat(file: string, html: string): NewPageDraftContent['format'] {
  if (isMarkdownFile(file)) {
    return 'markdown';
  }
  const isTemplate = /^\s*---|\{\{|\{%/.test(html);
  return /\.html?$/i.test(file) && !isTemplate ? 'html' : undefined;
}

export function parsePageContentFromFile(
  workspacePath: string,
  relativePath: string,
  pagePath: string,
): NewPageDraftContent | null {
  const html = readPageHtml(workspacePath, relativePath);
  if (html === null) {
    return null;
  }
  const format = pageFormat(relativePath, html);
  return { pagePath, ...(format ? { format } : {}), ...extractFromHtml(html) };
}

export function loadExistingPageContents(
  workspacePath: string,
  profile: SeoDiscoveryProfile,
  excludePaths: string[] = [],
): NewPageDraftContent[] {
  const exclude = new Set(excludePaths.map((p) => pageRankKey(p)));
  const out: NewPageDraftContent[] = [];
  for (const page of profile.pages) {
    if (exclude.has(pageRankKey(page.path))) {
      continue;
    }
    const source = page.sourceFiles[0];
    if (!source) {
      continue;
    }
    const parsed = parsePageContentFromFile(workspacePath, source, page.path);
    if (parsed) {
      out.push(parsed);
    }
  }
  return out;
}

function withoutTrailingSlash(path: string): string {
  return path.endsWith('/') ? path.slice(0, -1) : path;
}

/** Rendered Markdown encodes spaces and accents; compare the address as people write it. */
function decodeAddress(address: string): string {
  try {
    return decodeURIComponent(address);
  } catch {
    return address;
  }
}

/** The form in which two page addresses are compared. */
export function comparablePath(address: string): string {
  return decodeAddress(withoutTrailingSlash(pageRankKey(address)));
}

/** Does this link, written in `file`, lead to the page? Markdown may link to its file. */
function leadsTo(
  href: string,
  file: string,
  target: { path: string; sourceFiles: string[] },
): boolean {
  const address = href.replace(/&amp;/g, '&').split(/[?#]/)[0]!;
  if (!address) {
    return false;
  }
  if (comparablePath(address) === target.path) {
    return true;
  }
  const linkedFile = decodeAddress(address);
  if (!isMarkdownFile(linkedFile)) {
    return false;
  }
  if (linkedFile.startsWith('/')) {
    // From the root of the content, which can be a folder of the repository.
    return target.sourceFiles.some((source) => `/${source}`.endsWith(linkedFile));
  }
  return target.sourceFiles.includes(posix.join(posix.dirname(file), linkedFile));
}

export function countInboundLinksToPath(
  workspacePath: string,
  profile: SeoDiscoveryProfile,
  targetPath: string,
  /** File of the page, for a new page that the profile does not list. */
  targetFile?: string,
): number {
  const path = comparablePath(targetPath);
  const target = {
    path,
    sourceFiles: [
      ...profile.pages
        .filter((page) => comparablePath(page.path) === path)
        .flatMap((page) => page.sourceFiles),
      ...(targetFile ? [targetFile] : []),
    ],
  };
  const files = new Set<string>([
    ...profile.sources.links,
    ...profile.sources.titles,
    ...profile.pages.flatMap((p) => p.sourceFiles),
  ]);
  let count = 0;
  for (const rel of files) {
    const html = readPageHtml(workspacePath, rel);
    if (html === null) {
      continue;
    }
    const hrefRe = /href=["']([^"']+)["']/gi;
    let match: RegExpExecArray | null;
    while ((match = hrefRe.exec(html)) !== null) {
      const href = match[1] ?? '';
      if (leadsTo(href, rel, target)) {
        count += 1;
        break;
      }
    }
  }
  return count;
}

export function sitemapListsPath(
  workspacePath: string,
  profile: SeoDiscoveryProfile,
  targetPath: string,
): boolean {
  const target = pageRankKey(targetPath);
  for (const rel of profile.sources.sitemap) {
    const full = join(workspacePath, rel);
    if (!existsSync(full)) {
      continue;
    }
    const xml = readFileSync(full, 'utf8');
    if (xml.includes(target) || xml.includes(`<loc>${target}`)) {
      return true;
    }
    const absoluteNeedle = target.startsWith('/') ? target : `/${target}`;
    if (xml.includes(absoluteNeedle)) {
      return true;
    }
  }
  return false;
}

export function sitemapDiffListsPath(
  diff: string,
  targetPath: string,
): boolean {
  const target = pageRankKey(targetPath);
  if (!diff.includes('sitemap')) {
    return false;
  }
  return diff.includes(`+`) && diff.includes(target);
}