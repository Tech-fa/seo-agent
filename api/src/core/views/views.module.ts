import { Module, forwardRef } from '@nestjs/common';
import { AgentSessionModule } from '../agent-session/agent-session.module';
import { AgentsModule } from '../agents/agents.module';
import { InstancesModule } from '../instances/instances.module';
import { StoreModule } from '../store/store.module';
import { ViewsController } from './views.controller';
import { ViewsService } from './views.service';

@Module({
  imports: [
    StoreModule,
    AgentsModule,
    forwardRef(() => InstancesModule),
    forwardRef(() => AgentSessionModule),
  ],
  controllers: [ViewsController],
  providers: [ViewsService],
  exports: [ViewsService],
})
export class ViewsModule {}