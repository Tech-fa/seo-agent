import type { ConnectionSummary } from '../views/settings/connection.types';
import type { WorkspaceSummary } from '../views/workspaces/workspace.types';

export interface KindRequires {
  git?: boolean;
  connections?: { provider: string; scopes: string[] }[];
  capabilities?: string[];
}

export function missingKindRequirements(
  workspace: WorkspaceSummary,
  requires: KindRequires | undefined,
  connections: ConnectionSummary[],
): string[] {
  const missing: string[] = [];
  if (requires?.git) {
    if (
      !workspace.git ||
      !workspace.gitOrigin ||
      !workspace.gitBranch
    ) {
      missing.push('git repository with a configured origin');
    }
  }

  for (const req of requires?.connections ?? []) {
    const conn = connections.find((c) => c.provider === req.provider);
    const scopeList = req.scopes.length ? req.scopes.join(', ') : '(any scope)';
    const satisfied =
      conn?.status === 'connected' &&
      req.scopes.every((scope) => conn.grantedScopes.includes(scope));
    if (!satisfied) {
      missing.push(`connection:${req.provider} (${scopeList})`);
    }
  }

  return missing;
}