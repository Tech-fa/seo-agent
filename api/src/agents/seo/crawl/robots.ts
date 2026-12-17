export interface RobotsRules {
  disallows: string[];
  allows: string[];
  sitemaps: string[];
}

export function parseRobotsTxt(text: string, userAgent: string): RobotsRules {
  const lines = text.split(/\r?\n/);
  const groups: { agents: string[]; rules: RobotsRules }[] = [];
  let currentAgents: string[] = [];
  let current: RobotsRules = { disallows: [], allows: [], sitemaps: [] };
  const globalSitemaps: string[] = [];

  const flush = (): void => {
    if (currentAgents.length > 0) {
      groups.push({ agents: [...currentAgents], rules: current });
    }
    currentAgents = [];
    current = { disallows: [], allows: [], sitemaps: [] };
  };

  for (const raw of lines) {
    const line = raw.split('#')[0]?.trim() ?? '';
    if (!line) {
      continue;
    }
    const colon = line.indexOf(':');
    if (colon < 0) {
      continue;
    }
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();

    if (key === 'user-agent') {
      if (
        currentAgents.length > 0 &&
        (current.disallows.length > 0 || current.allows.length > 0)
      ) {
        flush();
      }
      currentAgents.push(value.toLowerCase());
    } else if (key === 'disallow' && value) {
      current.disallows.push(value);
    } else if (key === 'allow' && value) {
      current.allows.push(value);
    } else if (key === 'sitemap' && value) {
      globalSitemaps.push(value);
    }
  }
  flush();

  const ua = userAgent.toLowerCase();
  const match =
    groups.find((g) => g.agents.includes(ua)) ??
    groups.find((g) => g.agents.includes('*')) ??
    null;

  const rules = match?.rules ?? { disallows: [], allows: [], sitemaps: [] };
  return {
    disallows: rules.disallows,
    allows: rules.allows,
    sitemaps: [...globalSitemaps, ...rules.sitemaps],
  };
}

export function isPathAllowed(rules: RobotsRules, path: string): boolean {
  let bestAllow: string | null = null;
  let bestDisallow: string | null = null;

  const matchLen = (prefix: string): boolean => {
    if (prefix === '') {
      return true;
    }
    return path.startsWith(prefix);
  };

  for (const allow of rules.allows) {
    if (matchLen(allow) && (bestAllow === null || allow.length > bestAllow.length)) {
      bestAllow = allow;
    }
  }
  for (const disallow of rules.disallows) {
    if (
      matchLen(disallow) &&
      (bestDisallow === null || disallow.length > bestDisallow.length)
    ) {
      bestDisallow = disallow;
    }
  }

  if (bestAllow !== null && bestDisallow !== null) {
    return bestAllow.length >= bestDisallow.length;
  }
  if (bestDisallow !== null) {
    return false;
  }
  return true;
}

export function isUrlAllowed(rules: RobotsRules, url: URL): boolean {
  return isPathAllowed(rules, url.pathname);
}