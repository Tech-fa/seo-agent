import type { IConnectionsService } from './connections.service.interface';

export function createConnectionsStub(
  overrides: Partial<IConnectionsService> = {},
): IConnectionsService {
  return {
    moduleId: 'connections',
    missingConnections: (req) => req,
    listConnections: () => [],
    connect: async () => ({ authorizationUrl: '' }),
    reconnect: async () => ({ authorizationUrl: '' }),
    disconnect: () => {},
    getClient: async () => {
      throw new Error('connections stub: getClient not configured');
    },
    request: async (fn) => fn(),
    refreshScopeState: () => {},
    getPageSpeedInsightsApiKey: () => null,
    ...overrides,
  };
}