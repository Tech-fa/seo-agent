import { Module, forwardRef } from '@nestjs/common';
import { ConnectionsModule } from '../connections/connections.module';
import { AgentsModule } from '../agents/agents.module';
import { ChangesModule } from '../changes/changes.module';
import { BrowserModule } from '../browser/browser.module';
import { ApprovalsModule } from '../approvals/approvals.module';
import { GitModule } from '../git/git.module';
import { MailModule } from '../mail/mail.module';
import { InstancesModule } from '../instances/instances.module';
import { StoreModule } from '../store/store.module';
import { ViewsModule } from '../views/views.module';
import { ToolsController } from './tools.controller';
import { PassContextStore } from './pass-context.store';
import { ToolsService } from './tools.service';

@Module({
  imports: [
    StoreModule,
    ChangesModule,
    GitModule,
    BrowserModule,
    AgentsModule,
    forwardRef(() => ViewsModule),
    forwardRef(() => MailModule),
    forwardRef(() => ApprovalsModule),
    forwardRef(() => InstancesModule),
    forwardRef(() => ConnectionsModule),
  ],
  controllers: [ToolsController],
  providers: [PassContextStore, ToolsService],
  exports: [ToolsService, PassContextStore],
})
export class ToolsModule {}