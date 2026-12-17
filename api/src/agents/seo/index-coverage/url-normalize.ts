const TRACKING_QUERY_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'gclid',
  'fbclid',
  'mc_cid',
  'mc_eid',
]);

export function normalizeComparableUrl(url: string): string | null {
  try {
    const u = new URL(url);
    u.hash = '';
    return u.href;
  } catch {
    return null;
  }
}

export function pathnameKey(url: string): string | null {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`;
  } catch {
    return null;
  }
}

/** Strip tracking params; remaining query distinguishes alternate parameter URLs. */
export function parameterSignature(url: string): string | null {
  try {
    const u = new URL(url);
    const kept: string[] = [];
    u.searchParams.forEach((value, key) => {
      if (!TRACKING_QUERY_PARAMS.has(key.toLowerCase())) {
        kept.push(`${key}=${value}`);
      }
    });
    kept.sort();
    return `${u.origin}${u.pathname}${kept.length ? `?${kept.join('&')}` : ''}`;
  } catch {
    return null;
  }
}