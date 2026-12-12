import { forwardRef, Module } from '@nestjs/common';
import { InstancesModule } from '../instances/instances.module';
import { StoreModule } from '../store/store.module';
import { ToolsModule } from '../tools/tools.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { AgentSessionService } from './agent-session.service';
import { TranscriptService } from './transcript.service';

@Module({
  imports: [
    StoreModule,
    forwardRef(() => InstancesModule),
    forwardRef(() => WorkspacesModule),
    forwardRef(() => ToolsModule),
  ],
  providers: [AgentSessionService, TranscriptService],
  exports: [AgentSessionService, TranscriptService],
})
export class AgentSessionModule {}