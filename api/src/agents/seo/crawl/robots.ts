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

/** One spelling for an address: `/café`, `/caf%c3%a9` and `/caf%C3%A9` are the same. */
function normalize(text: string): string {
  return text
    .replace(/[\u0080-\uFFFF]+/g, (part) => Buffer.from(part).toString('hex').replace(/../g, '%$&'))
    .replace(/%[0-9a-f]{2}/gi, (code) => {
      const char = String.fromCharCode(parseInt(code.slice(1), 16));
      return /[\w.~-]/.test(char) ? char : code.toUpperCase();
    });
}

/** Google reads the first 500 KiB. */
const MAX_ROBOTS_LENGTH = 500 * 1024;

export function readRobotsFile(text: string): RobotsFile {
  const file: RobotsFile = { groups: [], sitemaps: [] };
  let group: RobotsGroup | null = null;
  let hasRules = false;

  for (const raw of text.slice(0, MAX_ROBOTS_LENGTH).split(/\r\n|\r|\n/)) {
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
        group?.[key === 'allow' ? 'allows' : 'disallows'].push(normalize(value));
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
  const pattern = isWhole ? rule.slice(0, -1) : rule;
  const star = pattern.indexOf('*');
  if (!path.startsWith(star < 0 ? pattern : pattern.slice(0, star))) {
    return false;
  }
  if (star < 0) {
    return !isWhole || pattern.length === path.length;
  }
  let at = star;
  const parts = pattern.slice(star + 1).split('*');
  const last = isWhole ? (parts.pop() ?? '') : '';
  for (const part of parts) {
    const found = path.indexOf(part, at);
    if (found < 0) {
      return false;
    }
    at = found + part.length;
  }
  return path.length - last.length >= at && path.endsWith(last);
}

/** The longest rule that matches wins, and allow wins a tie. */
export function isPathAllowed(rules: RobotsRules, path: string): boolean {
  const address = normalize(path);
  const longest = (list: string[]): number =>
    list.reduce(
      (length, rule) => (rule.length > length && matches(rule, address) ? rule.length : length),
      0,
    );
  return longest(rules.allows) >= longest(rules.disallows);
}

export function isUrlAllowed(rules: RobotsRules, url: URL): boolean {
  return isPathAllowed(rules, url.pathname + url.search);
}
