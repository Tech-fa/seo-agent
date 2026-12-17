import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import * as cheerio from 'cheerio';
import type { SeoDiscoveryProfile } from '../profile.types';
import { pageRankKey } from '../onpage/evidence';
import type { NewPageDraftContent } from './types';
import { countWords, normalizeParagraph } from './tokens';

function extractFromHtml(html: string): Omit<NewPageDraftContent, 'pagePath'> {
  const $ = cheerio.load(html);
  const title = $('title').first().text().trim();
  const metaDescription =
    $('meta[name="description"]').attr('content')?.trim() ?? '';
  const h1 = $('h1').first().text().trim();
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

export function parsePageContentFromFile(
  workspacePath: string,
  relativePath: string,
  pagePath: string,
): NewPageDraftContent | null {
  const full = join(workspacePath, relativePath);
  if (!existsSync(full)) {
    return null;
  }
  const html = readFileSync(full, 'utf8');
  return { pagePath, ...extractFromHtml(html) };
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

export function countInboundLinksToPath(
  workspacePath: string,
  profile: SeoDiscoveryProfile,
  targetPath: string,
): number {
  const target = pageRankKey(targetPath);
  const files = new Set<string>([
    ...profile.sources.links,
    ...profile.sources.titles,
    ...profile.pages.flatMap((p) => p.sourceFiles),
  ]);
  let count = 0;
  for (const rel of files) {
    const full = join(workspacePath, rel);
    if (!existsSync(full)) {
      continue;
    }
    const html = readFileSync(full, 'utf8');
    const hrefRe = /href=["']([^"']+)["']/gi;
    let match: RegExpExecArray | null;
    while ((match = hrefRe.exec(html)) !== null) {
      const href = match[1] ?? '';
      if (pageRankKey(href) === target) {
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