import type { PageFacts } from '../crawl/types';

const NOT_FOUND_TITLE = /not\s*found|404|page\s*(doesn't|does\s*not)\s*exist/i;

export function isThinNotFound200(page: PageFacts): boolean {
  if (page.status !== 200) {
    return false;
  }
  const title = page.title ?? '';
  if (NOT_FOUND_TITLE.test(title)) {
    return true;
  }
  const h1 = page.h1s.join(' ');
  if (NOT_FOUND_TITLE.test(h1)) {
    return true;
  }
  const bodyText = `${title} ${h1}`;
  const wordCount = bodyText.trim().split(/\s+/).filter(Boolean).length;
  return wordCount > 0 && wordCount < 12 && NOT_FOUND_TITLE.test(bodyText);
}