import { Injectable } from '@nestjs/common';
import type { PackConnectionRequirement } from '../sdk/pack-types';
import type { IConnectionsService } from './connections.service.interface';

@Injectable()
export class ConnectionsService implements IConnectionsService {
  readonly moduleId = 'connections' as const;

  missingConnections(
    requirements: PackConnectionRequirement[],
  ): PackConnectionRequirement[] {
    return requirements;
  }
}