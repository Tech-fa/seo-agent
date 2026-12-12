import { Injectable } from '@nestjs/common';
import type { IAgentSessionService } from './agent-session.service.interface';

@Injectable()
export class AgentSessionService implements IAgentSessionService {
  readonly moduleId = 'agent-session' as const;
}
