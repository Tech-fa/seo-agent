/** True when `url` matches a pack manifest glob (`*` = any suffix). */
export function urlMatchesBlockedPattern(
  url: string,
  pattern: string,
): boolean {
  let normalized: URL;
  try {
    normalized = new URL(url);
  } catch {
    return false;
  }
  const target = `${normalized.origin}${normalized.pathname}${normalized.search}`;

  if (pattern.endsWith('*')) {
    return target.startsWith(pattern.slice(0, -1));
  }
  return target === pattern;
}

export function isUrlBlockedForPack(
  url: string,
  patterns: string[] | undefined,
): boolean {
  if (!patterns?.length) {
    return false;
  }
  return patterns.some((pattern) => urlMatchesBlockedPattern(url, pattern));
}