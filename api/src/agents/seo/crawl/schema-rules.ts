import { isLocalBusinessType, typesOf } from '../local-business/schema-types';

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

/** The rules of a type; a type below LocalBusiness follows those of LocalBusiness. */
function requiredFor(type: string): string[] {
  const rules = isLocalBusinessType(type) ? 'LocalBusiness' : type;
  return Object.hasOwn(REQUIRED_BY_TYPE, rules) ? REQUIRED_BY_TYPE[rules]! : [];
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
    const reported = new Set<string>();
    for (const type of typesOf(record)) {
      for (const prop of requiredFor(type)) {
        if (!hasProp(record, prop) && !reported.has(prop)) {
          reported.add(prop);
          issues.push({
            type,
            message: `Missing required property "${prop}" for @type ${type}`,
          });
        }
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