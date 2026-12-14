import { Module, forwardRef } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module';
import { BrowserModule } from '../browser/browser.module';
import { GitModule } from '../git/git.module';
import { InstancesModule } from '../instances/instances.module';
import { StoreModule } from '../store/store.module';
import { ToolsController } from './tools.controller';
import { PassContextStore } from './pass-context.store';
import { ToolsService } from './tools.service';

@Module({
  imports: [
    StoreModule,
    GitModule,
    BrowserModule,
    AgentsModule,
    forwardRef(() => InstancesModule),
  ],
  controllers: [ToolsController],
  providers: [PassContextStore, ToolsService],
  exports: [ToolsService, PassContextStore],
})
export class ToolsModule {}