export interface RobotsRules {
  disallows: string[];
  allows: string[];
}

interface RobotsGroup extends RobotsRules {
  agents: string[];
}

export interface RobotsFile {
  groups: RobotsGroup[];
  sitemaps: string[];
}

/** "Googlebot/2.1" and "googlebot*" are the same crawler: only the name counts. */
function agentName(value: string): string {
  return value === '*' ? '*' : (/^[a-z_-]*/.exec(value.toLowerCase())?.[0] ?? '');
}

export function readRobotsFile(text: string): RobotsFile {
  const file: RobotsFile = { groups: [], sitemaps: [] };
  let group: RobotsGroup | null = null;
  let hasRules = false;

  for (const raw of text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    const line = raw.split('#')[0]?.trim() ?? '';
    const colon = line.indexOf(':');
    if (colon < 0) {
      continue;
    }
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();

    if (key === 'user-agent') {
      if (!group || hasRules) {
        group = { agents: [], disallows: [], allows: [] };
        file.groups.push(group);
        hasRules = false;
      }
      group.agents.push(agentName(value));
    } else if (key === 'disallow' || key === 'allow') {
      // An empty rule allows everything, and still ends the list of crawlers.
      hasRules = true;
      if (value) {
        group?.[key === 'allow' ? 'allows' : 'disallows'].push(value);
      }
    } else if (key === 'sitemap' && value) {
      file.sitemaps.push(value);
    }
  }
  return file;
}

/** The rules of every group that names this crawler, or null when none does. */
export function rulesFor(file: RobotsFile, userAgent: string): RobotsRules | null {
  const name = agentName(userAgent);
  const groups = file.groups.filter(({ agents }) => agents.includes(name));
  return groups.length === 0
    ? null
    : {
        disallows: groups.flatMap(({ disallows }) => disallows),
        allows: groups.flatMap(({ allows }) => allows),
      };
}

export function parseRobotsTxt(
  text: string,
  userAgent: string,
): RobotsRules & { sitemaps: string[] } {
  const file = readRobotsFile(text);
  const rules = rulesFor(file, userAgent) ??
    rulesFor(file, '*') ?? { disallows: [], allows: [] };
  return { ...rules, sitemaps: file.sitemaps };
}

/** `*` stands for any characters, `$` at the end for the end of the address. */
function matches(rule: string, path: string): boolean {
  const isWhole = rule.endsWith('$');
  const pattern = (isWhole ? rule.slice(0, -1) : rule)
    // Addresses are percent-encoded, rules are often not.
    .replace(/[^\x20-\x7E]+/gu, (text) => encodeURIComponent(text));
  const [start = '', ...parts] = pattern.split('*');
  if (!path.startsWith(start)) {
    return false;
  }
  let at = start.length;
  const last = isWhole ? parts.pop() : undefined;
  for (const part of parts) {
    const found = path.indexOf(part, at);
    if (found < 0) {
      return false;
    }
    at = found + part.length;
  }
  if (!isWhole) {
    return true;
  }
  return last === undefined
    ? at === path.length
    : path.length - last.length >= at && path.endsWith(last);
}

/** The longest rule that matches wins, and allow wins a tie. */
export function isPathAllowed(rules: RobotsRules, path: string): boolean {
  const longest = (list: string[]): number =>
    Math.max(-1, ...list.filter((rule) => matches(rule, path)).map(({ length }) => length));
  return longest(rules.allows) >= longest(rules.disallows);
}

export function isUrlAllowed(rules: RobotsRules, url: URL): boolean {
  return isPathAllowed(rules, url.pathname + url.search);
}
