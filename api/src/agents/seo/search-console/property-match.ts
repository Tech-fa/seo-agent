export function hostFromDomainValue(domain: string): string {
  const trimmed = domain.trim();
  const withScheme = trimmed.includes('://') ? trimmed : `https://${trimmed}`;
  return new URL(withScheme).hostname.toLowerCase();
}

/** Registrable apex: www.example.com → example.com */
export function apexHost(hostname: string): string {
  const parts = hostname.toLowerCase().split('.').filter(Boolean);
  if (parts.length <= 2) {
    return parts.join('.');
  }
  return parts.slice(-2).join('.');
}

export function propertyCandidatesForHost(hostname: string): string[] {
  const host = hostname.toLowerCase();
  const apex = apexHost(host);
  const candidates = [
    `sc-domain:${apex}`,
    `https://${host}/`,
    `http://${host}/`,
  ];
  if (host !== apex) {
    candidates.push(`https://${apex}/`, `http://${apex}/`);
  }
  return candidates;
}

/**
 * Match a discovered site domain to a Search Console property.
 * Prefers domain (sc-domain) over URL-prefix properties.
 */
export function matchSearchConsoleProperty(
  domainValue: string,
  siteUrls: string[],
): string | null {
  const host = hostFromDomainValue(domainValue);
  const siteSet = new Set(siteUrls.map((u) => u.trim()));
  for (const candidate of propertyCandidatesForHost(host)) {
    if (siteSet.has(candidate)) {
      return candidate;
    }
  }
  return null;
}