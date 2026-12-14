import { Body, Controller, Get, Param, Patch } from '@nestjs/common';
import { toAgentHttpException } from './agent.errors.mapper';
import { PatchAgentKindDto } from './agents.dtos';
import { AgentsService } from './agents.service';

@Controller('agents')
export class AgentsController {
  constructor(private readonly agents: AgentsService) {}

  @Get()
  list() {
    return { kinds: this.agents.listKinds() };
  }

  @Patch(':kindId')
  patchKind(@Param('kindId') kindId: string, @Body() body: PatchAgentKindDto) {
    try {
      return this.agents.patchKindEnabled(kindId, body.enabled);
    } catch (error) {
      throw toAgentHttpException(error);
    }
  }
}