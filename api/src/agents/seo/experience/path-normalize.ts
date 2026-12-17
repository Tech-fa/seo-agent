/** D2: lowercase host, no trailing slash except root, query dropped. */
export function normalizePageUrl(raw: string): string {
  const withScheme = raw.includes('://') ? raw : `https://${raw}`;
  const url = new URL(withScheme);
  url.hostname = url.hostname.toLowerCase();
  url.search = '';
  url.hash = '';
  if (url.pathname !== '/' && url.pathname.endsWith('/')) {
    url.pathname = url.pathname.slice(0, -1);
  }
  return `${url.origin}${url.pathname}`;
}

/** Normalise GA4 `landingPagePlusQueryString` to a path (leading slash, no trailing slash except /). */
export function normalizeLandingPath(
  landingPagePlusQueryString: string,
  siteHost: string,
): string {
  const host = siteHost.toLowerCase();
  const trimmed = landingPagePlusQueryString.trim();
  if (!trimmed || trimmed === '(not set)') {
    return '/';
  }
  if (trimmed.includes('://')) {
    return new URL(normalizePageUrl(trimmed)).pathname || '/';
  }
  const pathPart = trimmed.split('?')[0] ?? trimmed;
  const path = pathPart.startsWith('/') ? pathPart : `/${pathPart}`;
  try {
    return new URL(normalizePageUrl(`https://${host}${path}`)).pathname || '/';
  } catch {
    return '/';
  }
}