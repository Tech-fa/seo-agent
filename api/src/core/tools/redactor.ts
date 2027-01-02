const SENSITIVE_KEY =
  /token|secret|password|authorization|cookie/i;

const URL_WITH_USERINFO = /(https?:\/\/)([^/@\s]+)@/gi;

const MAX_SUMMARY_CHARS = 2000;

/** `client_secret=…` or `"access_token": "…"`, also inside escaped JSON. */
const NAMED_SECRET =
  /((?:access_token|refresh_token|id_token|client_secret|api[_-]?key|password)\\?["']?\s*[:=]\s*\\?["']?)[^\s"'\\&,;}]+/gi;

const BEARER = /\b(Bearer)\s+[\w.~+/=-]{16,}/gi;

/** Access token, refresh token, client secret and API key of Google, and any JWT. */
const KNOWN_TOKEN =
  /\bya29\.[\w.-]+|\b1\/\/[\w-]{20,}|\bGOCSPX-[\w-]+|\bAIza[\w-]{30,}|\beyJ[\w-]+\.[\w-]+\.[\w-]*/g;

export function redactString(value: string): string {
  return value
    .replace(URL_WITH_USERINFO, '$1***@')
    .replace(NAMED_SECRET, '$1***')
    .replace(BEARER, '$1 ***')
    .replace(KNOWN_TOKEN, '***');
}

export function redactValue(value: unknown): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return redactString(value);
  }
  if (Array.isArray(value)) {
    return value.map((entry) => redactValue(entry));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      if (SENSITIVE_KEY.test(key)) {
        out[key] = '***';
      } else {
        out[key] = redactValue(child);
      }
    }
    return out;
  }
  return value;
}

export function summarizeToolResult(value: unknown): string {
  let text: string;
  try {
    text =
      typeof value === 'string' ? value : JSON.stringify(redactValue(value));
  } catch {
    text = String(value);
  }
  text = redactString(text);
  if (text.length <= MAX_SUMMARY_CHARS) {
    return text;
  }
  return `${text.slice(0, MAX_SUMMARY_CHARS - 1)}…`;
}