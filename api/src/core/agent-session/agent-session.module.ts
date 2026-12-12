import { Module } from '@nestjs/common';
import { AgentSessionService } from './agent-session.service';

@Module({
  providers: [AgentSessionService],
  exports: [AgentSessionService],
})
export class AgentSessionModule {}
