const PATH_SEGMENT_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

export class InvalidJsonPathError extends Error {
  constructor(path: string) {
    super(`Invalid JSON path: ${path}`);
    this.name = 'InvalidJsonPathError';
  }
}

export function assertValidJsonPath(path: string): void {
  if (path === 'id' || path === 'workspaceId' || path === 'instanceId') {
    return;
  }
  if (path === 'createdAt' || path === 'updatedAt') {
    return;
  }
  const segments = path.split('.');
  for (const segment of segments) {
    if (!PATH_SEGMENT_RE.test(segment)) {
      throw new InvalidJsonPathError(path);
    }
  }
}

export function sqliteJsonExtract(path: string, column = 'body'): string {
  assertValidJsonPath(path);
  if (path === 'id') {
    return 'id';
  }
  if (path === 'workspaceId') {
    return 'workspace_id';
  }
  if (path === 'instanceId') {
    return 'instance_id';
  }
  if (path === 'createdAt') {
    return 'created_at';
  }
  if (path === 'updatedAt') {
    return 'updated_at';
  }
  const jsonPath = `$.${path.split('.').join('.')}`;
  return `json_extract(${column}, '${jsonPath.replace(/'/g, "''")}')`;
}