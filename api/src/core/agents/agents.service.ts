import { Injectable } from '@nestjs/common';
import type { IAgentsService } from './agents.service.interface';

@Injectable()
export class AgentsService implements IAgentsService {
  readonly moduleId = 'agents' as const;
}
