const SENSITIVE_KEY =
  /token|secret|password|authorization|cookie/i;

const URL_WITH_USERINFO = /(https?:\/\/)([^/@\s]+)@/gi;

const MAX_SUMMARY_CHARS = 2000;

export function redactString(value: string): string {
  return value.replace(URL_WITH_USERINFO, '$1***@');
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