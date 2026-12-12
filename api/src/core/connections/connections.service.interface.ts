import type { PackConnectionRequirement } from '../sdk/pack-types';

/** Public contract for the `connections` core module. */
export interface IConnectionsService {
  readonly moduleId: 'connections';

  /**
   * Connection requirements that are not satisfied yet.
   * Fully implemented in WI-3013; until then the default is "all missing".
   */
  missingConnections(
    requirements: PackConnectionRequirement[],
  ): PackConnectionRequirement[];
}