import { forwardRef, Module } from '@nestjs/common';
import { AgentSessionModule } from '../agent-session/agent-session.module';
import { AgentsModule } from '../agents/agents.module';
import { ConnectionsModule } from '../connections/connections.module';
import { MailModule } from '../mail/mail.module';
import { StoreModule } from '../store/store.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { InstancesController } from './instances.controller';
import { InstancesService } from './instances.service';

@Module({
  imports: [
    StoreModule,
    AgentsModule,
    forwardRef(() => ConnectionsModule),
    forwardRef(() => WorkspacesModule),
    forwardRef(() => AgentSessionModule),
    forwardRef(() => MailModule),
  ],
  controllers: [InstancesController],
  providers: [InstancesService],
  exports: [InstancesService],
})
export class InstancesModule {}