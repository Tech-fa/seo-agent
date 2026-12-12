import { Injectable } from '@nestjs/common';
import type { IConnectionsService } from './connections.service.interface';

@Injectable()
export class ConnectionsService implements IConnectionsService {
  readonly moduleId = 'connections' as const;
}
