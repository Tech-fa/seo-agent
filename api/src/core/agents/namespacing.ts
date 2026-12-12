/** Kind ids: lowercase letter, then 1–30 more chars from [a-z0-9-]. */
/** 1–31 characters: leading letter, then letters, digits or hyphens. */
export const KIND_ID_RE = /^[a-z][a-z0-9-]{0,30}$/;

const LOCAL_NAME_RE = /^[a-z][a-z0-9_]{0,62}$/;

export function assertKindId(id: string): boolean {
  return KIND_ID_RE.test(id);
}

export function assertLocalName(name: string): boolean {
  return LOCAL_NAME_RE.test(name);
}

export function namespaceToolName(kindId: string, name: string): string {
  return `${kindId}.${name}`;
}

export function namespaceCollection(kindId: string, name: string): string {
  const kindPart = kindId.replace(/-/g, '_');
  return `${kindPart}_${name}`;
}

export function namespaceActionTypeId(kindId: string, id: string): string {
  return `${kindId}.${id}`;
}

export function namespaceBudgetKey(kindId: string, key: string): string {
  return `${kindId}.${key}`;
}

export function namespaceEventType(kindId: string, type: string): string {
  return `${kindId}.${type}`;
}

export function namespaceTaskId(kindId: string, slug: string): string {
  return `${kindId}.${slug}`;
}

export function namespaceViewId(kindId: string, slug: string): string {
  return `${kindId}.${slug}`;
}

export function namespaceSummaryProviderId(kindId: string, id: string): string {
  return `${kindId}.${id}`;
}

export function namespaceGuardRuleId(kindId: string, id: string): string {
  return `${kindId}.${id}`;
}

export function namespaceJobId(kindId: string, id: string): string {
  return `${kindId}.${id}`;
}

export function namespaceEligibilityRuleId(kindId: string, id: string): string {
  return `${kindId}.${id}`;
}

export function namespaceEvaluatorChangeKind(
  kindId: string,
  changeKind: string,
): string {
  return `${kindId}.${changeKind}`;
}