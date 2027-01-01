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

/** GA4's name for sessions without a landing page. They are not visits to the home page. */
export const LANDING_PAGE_NOT_SET = '(not set)';

/** Normalise GA4 `landingPagePlusQueryString` to a path (leading slash, no trailing slash except /). */
export function normalizeLandingPath(
  landingPagePlusQueryString: string,
  siteHost: string,
): string {
  const host = siteHost.toLowerCase();
  const trimmed = landingPagePlusQueryString.trim();
  if (!trimmed || trimmed === LANDING_PAGE_NOT_SET) {
    return LANDING_PAGE_NOT_SET;
  }
  const pathPart = trimmed.split('?')[0] ?? trimmed;
  const path = pathPart.startsWith('/') ? pathPart : `/${pathPart}`;
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      return new URL(normalizePageUrl(trimmed)).pathname || '/';
    }
    return new URL(normalizePageUrl(`https://${host}${path}`)).pathname || '/';
  } catch {
    return '/';
  }
}