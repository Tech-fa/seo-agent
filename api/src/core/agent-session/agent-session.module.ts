import { forwardRef, Module } from '@nestjs/common';
import { GitSettingsModule } from '../git/git-settings.module';
import { InstancesModule } from '../instances/instances.module';
import { StoreModule } from '../store/store.module';
import { ToolsModule } from '../tools/tools.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { AgentSessionService } from './agent-session.service';
import { InstanceStreamService } from './instance-stream.service';
import { MessagesService } from './messages.service';
import { StreamController } from './stream.controller';
import { TranscriptService } from './transcript.service';

@Module({
  imports: [
    StoreModule,
    GitSettingsModule,
    forwardRef(() => InstancesModule),
    forwardRef(() => WorkspacesModule),
    forwardRef(() => ToolsModule),
  ],
  controllers: [StreamController],
  providers: [
    AgentSessionService,
    InstanceStreamService,
    MessagesService,
    TranscriptService,
  ],
  exports: [
    AgentSessionService,
    InstanceStreamService,
    MessagesService,
    TranscriptService,
  ],
})
export class AgentSessionModule {}