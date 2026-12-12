import type { PackConnectionRequirement } from '../sdk/pack-types';
import type { IConnectionsService } from '../connections/connections.service.interface';
import type { IWorkspacesService } from '../workspaces/workspaces.service.interface';

export function collectMissingRequirements(input: {
  workspaceId: string;
  requiresGit: boolean;
  connections: PackConnectionRequirement[];
  workspaces: IWorkspacesService;
  connectionsService: IConnectionsService;
}): string[] {
  const missing: string[] = [];

  if (
    input.requiresGit &&
    !input.workspaces.meetsGitRequirement(input.workspaceId, true)
  ) {
    missing.push('git repository with a configured origin');
  }

  const absent = input.connectionsService.missingConnections(
    input.connections,
  );
  for (const req of absent) {
    const scopeList = req.scopes.length ? req.scopes.join(', ') : '(any scope)';
    missing.push(`connection:${req.provider} (${scopeList})`);
  }

  return missing;
}