import { forwardRef, Module } from '@nestjs/common';
import { AgentSessionModule } from '../agent-session/agent-session.module';
import { AgentsModule } from '../agents/agents.module';
import { ConnectionsModule } from '../connections/connections.module';
import { MailModule } from '../mail/mail.module';
import { StoreModule } from '../store/store.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { InstanceActivityController } from './instance-activity.controller';
import { InstancesController } from './instances.controller';
import { InstancesService } from './instances.service';
import { OverviewController } from './overview.controller';
import { OverviewService } from './overview.service';
import { OverviewStreamService } from './overview-stream.service';

@Module({
  imports: [
    StoreModule,
    AgentsModule,
    forwardRef(() => ConnectionsModule),
    forwardRef(() => WorkspacesModule),
    forwardRef(() => AgentSessionModule),
    forwardRef(() => MailModule),
  ],
  controllers: [
    OverviewController,
    InstanceActivityController,
    InstancesController,
  ],
  providers: [InstancesService, OverviewService, OverviewStreamService],
  exports: [InstancesService, OverviewService, OverviewStreamService],
})
export class InstancesModule {}