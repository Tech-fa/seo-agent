const COLLECTION_NAME_RE = /^[a-z][a-z0-9_]{1,62}$/;

export class InvalidCollectionNameError extends Error {
  constructor(name: string) {
    super(`Invalid collection name: ${name}`);
    this.name = 'InvalidCollectionNameError';
  }
}

export function assertValidCollectionName(name: string): void {
  if (!COLLECTION_NAME_RE.test(name)) {
    throw new InvalidCollectionNameError(name);
  }
}

export function quoteIdentifier(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}