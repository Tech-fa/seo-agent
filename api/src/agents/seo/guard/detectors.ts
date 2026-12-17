const ADDED_LINES_RE = /^\+(?!\+\+)(.*)$/gm;

function addedLines(diff: string): string[] {
  const lines: string[] = [];
  let match: RegExpExecArray | null;
  const re = new RegExp(ADDED_LINES_RE);
  while ((match = re.exec(diff)) !== null) {
    lines.push(match[1] ?? '');
  }
  return lines;
}

function diffTouchesPath(diff: string, fragment: string): boolean {
  return diff.includes(`+++ b/${fragment}`) || diff.includes(`--- a/${fragment}`);
}

export function detectsRobotsDisallowWidening(diff: string): boolean {
  if (!diffTouchesPath(diff, 'robots.txt')) {
    return false;
  }
  const added = addedLines(diff).join('\n');
  return /disallow:\s*\/\s*$/im.test(added) || /disallow:\s*\/\*/im.test(added);
}

export function detectsNoindexAdded(diff: string): boolean {
  const added = addedLines(diff).join('\n').toLowerCase();
  if (added.includes('noindex')) {
    return true;
  }
  return (
    /x-robots-tag:.*noindex/i.test(added) ||
    /"noindex"/i.test(added) ||
    /'noindex'/i.test(added)
  );
}

export function detectsCanonicalRemovedOrChanged(diff: string): boolean {
  const lowered = diff.toLowerCase();
  if (lowered.includes('rel="canonical"') || lowered.includes("rel='canonical'")) {
    if (/^\-.*canonical/m.test(diff) && !/^\+.*canonical/m.test(diff)) {
      return true;
    }
    if (
      /^\-.*canonical/m.test(diff) &&
      /^\+.*canonical/m.test(diff) &&
      !/^\-.*canonical.*\n\+.*canonical/m.test(diff)
    ) {
      const removed = diff.split('\n').filter((l) => l.startsWith('-'));
      const added = diff.split('\n').filter((l) => l.startsWith('+'));
      const remCanon = removed.some((l) => /canonical/i.test(l));
      const addCanon = added.some((l) => /canonical/i.test(l));
      if (remCanon && addCanon) {
        const remLine = removed.find((l) => /canonical/i.test(l)) ?? '';
        const addLine = added.find((l) => /canonical/i.test(l)) ?? '';
        if (remLine.trim() !== addLine.trim()) {
          return true;
        }
      }
    }
  }
  if (
    diffTouchesPath(diff, 'next.config') ||
    diff.includes('next.config.js') ||
    diff.includes('next.config.mjs')
  ) {
    const added = addedLines(diff).join('\n');
    if (/canonical/i.test(added) && /(^|\s)from\s*:/m.test(added)) {
      return true;
    }
  }
  if (diff.includes('nuxt.config')) {
    const added = addedLines(diff).join('\n');
    if (/canonical/i.test(added)) {
      return true;
    }
  }
  if (diff.includes('astro.config')) {
    const added = addedLines(diff).join('\n');
    if (/canonical/i.test(added) || /site:\s*['"]/i.test(added)) {
      return /canonical|site:/i.test(added);
    }
  }
  return false;
}

export function detectsRedirectAdded(diff: string): boolean {
  const added = addedLines(diff).join('\n');
  if (/redirect/i.test(added) && (diffTouchesPath(diff, 'vercel.json') || diff.includes('vercel.json'))) {
    return true;
  }
  if (diffTouchesPath(diff, '_redirects') || diff.includes('public/_redirects')) {
    return /\s+\d{3}\s+/m.test(added) || /\s+\//m.test(added);
  }
  if (diffTouchesPath(diff, 'nginx.conf') || /\.conf/.test(diff)) {
    return /rewrite\s+|return\s+30[1278]/i.test(added);
  }
  if (/router\.|routes\s*:/i.test(diff)) {
    return /redirect|path:\s*['"]/i.test(added);
  }
  if (/createRouter|vue-router/i.test(added) && /path:\s*['"]/i.test(added)) {
    return /redirect/i.test(added);
  }
  if (/meta\s+http-equiv=["']refresh/i.test(added)) {
    return true;
  }
  if (/window\.location|location\.href\s*=/i.test(added)) {
    return true;
  }
  return false;
}

export function detectsSitemapEntryRemoved(diff: string): boolean {
  if (!/sitemap.*\.xml/i.test(diff)) {
    return false;
  }
  const removed = diff.split('\n').filter((l) => l.startsWith('-'));
  const added = diff.split('\n').filter((l) => l.startsWith('+'));
  const removedUrls = removed.filter((l) => /<loc>/i.test(l));
  const addedUrls = added.filter((l) => /<loc>/i.test(l));
  if (removedUrls.length > addedUrls.length) {
    return true;
  }
  for (const line of removedUrls) {
    const url = line.replace(/^-/, '').trim();
    if (!addedUrls.some((a) => a.replace(/^\+/, '').trim() === url)) {
      return true;
    }
  }
  return false;
}

export function detectsPageDeletion(
  entries: { path: string; change: string }[] | undefined,
): boolean {
  if (!entries?.length) {
    return false;
  }
  return entries.some(
    (e) =>
      e.change === 'deleted' &&
      /\.(html?|vue|tsx|jsx|astro|mdx?)$/i.test(e.path),
  );
}

export function detectsPagePathFieldChange(
  diff: string,
  profile: { pages: { path: string; sourceFiles: string[] }[] } | null,
): string[] {
  if (!profile) {
    return [];
  }
  const removed = [
    ...diff.matchAll(/^-.*\bpath:\s*['"]([^'"]+)['"]/gm),
  ].map((m) => m[1]);
  const added = [...diff.matchAll(/^\+.*\bpath:\s*['"]([^'"]+)['"]/gm)].map(
    (m) => m[1],
  );
  if (removed.length === 0 || added.length === 0) {
    return [];
  }
  const changed: string[] = [];
  const routeChanged = removed.some(
    (from, index) => added[index] && from !== added[index],
  );
  if (!routeChanged) {
    return [];
  }
  for (const page of profile.pages) {
    if (page.sourceFiles.some((f) => diff.includes(f))) {
      changed.push(page.path);
    }
  }
  return [...new Set(changed)];
}

export function pagePathsWithUrlChange(
  diff: string,
  entries: { path: string; previousPath?: string; change: string }[] | undefined,
  profile: { pages: { path: string; sourceFiles: string[] }[] } | null,
): string[] {
  const fromPathFields = detectsPagePathFieldChange(diff, profile);
  const fromRenames: string[] = [];
  if (profile && entries) {
    for (const entry of entries) {
      if (entry.change === 'renamed' && entry.previousPath) {
        for (const page of profile.pages) {
          if (page.sourceFiles.some((f) => f === entry.previousPath || f === entry.path)) {
            fromRenames.push(page.path);
          }
        }
      }
    }
  }
  return [...new Set([...fromPathFields, ...fromRenames])];
}