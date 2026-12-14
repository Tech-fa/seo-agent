import { Module, forwardRef } from '@nestjs/common';
import { ApprovalsModule } from '../approvals/approvals.module';
import { AgentsModule } from '../agents/agents.module';
import { ChangesModule } from '../changes/changes.module';
import { AgentSessionModule } from '../agent-session/agent-session.module';
import { InstancesModule } from '../instances/instances.module';
import { StoreModule } from '../store/store.module';
import { ToolsModule } from '../tools/tools.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { LoopService } from './loop.service';

@Module({
  imports: [
    StoreModule,
    AgentsModule,
    ChangesModule,
    forwardRef(() => InstancesModule),
    forwardRef(() => WorkspacesModule),
    forwardRef(() => ToolsModule),
    forwardRef(() => AgentSessionModule), // MessagesService for queued summary provider
    forwardRef(() => ApprovalsModule),
  ],
  providers: [LoopService],
  exports: [LoopService],
})
export class LoopModule {}