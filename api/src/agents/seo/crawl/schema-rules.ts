/** Required properties per @type, aligned with Google structured data guidance. */
const REQUIRED_BY_TYPE: Record<string, string[]> = {
  Organization: ['name'],
  WebSite: ['name'],
  Article: ['headline', 'image', 'datePublished', 'author'],
  Product: ['name', 'image', 'offers'],
  FAQPage: ['mainEntity'],
  BreadcrumbList: ['itemListElement'],
  LocalBusiness: ['name', 'address'],
};

function asArray<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}

function readType(node: Record<string, unknown>): string | null {
  const t = node['@type'];
  if (typeof t === 'string') {
    return t;
  }
  if (Array.isArray(t) && typeof t[0] === 'string') {
    return t[0];
  }
  return null;
}

function hasProp(node: Record<string, unknown>, key: string): boolean {
  const v = node[key];
  if (v === undefined || v === null) {
    return false;
  }
  if (typeof v === 'string') {
    return v.trim().length > 0;
  }
  if (Array.isArray(v)) {
    return v.length > 0;
  }
  return true;
}

export interface JsonLdValidationIssue {
  type: string;
  message: string;
}

export function validateJsonLdNode(node: unknown): JsonLdValidationIssue[] {
  if (!node || typeof node !== 'object') {
    return [];
  }
  const obj = node as Record<string, unknown>;
  const graph = asArray(obj['@graph']);
  const nodes =
    graph.length > 0 ? graph : '@graph' in obj ? [] : [obj];
  const issues: JsonLdValidationIssue[] = [];

  for (const entry of nodes) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }
    const record = entry as Record<string, unknown>;
    const type = readType(record);
    if (!type) {
      continue;
    }
    const required = REQUIRED_BY_TYPE[type];
    if (!required) {
      continue;
    }
    for (const prop of required) {
      if (!hasProp(record, prop)) {
        issues.push({
          type,
          message: `Missing required property "${prop}" for @type ${type}`,
        });
      }
    }
  }
  return issues;
}

export function validateJsonLdParsed(parsed: unknown): JsonLdValidationIssue[] {
  if (Array.isArray(parsed)) {
    return parsed.flatMap((n) => validateJsonLdNode(n));
  }
  return validateJsonLdNode(parsed);
}