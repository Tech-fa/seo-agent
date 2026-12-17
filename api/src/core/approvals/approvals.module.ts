import { Module, forwardRef } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module';
import { BrowserModule } from '../browser/browser.module';
import { GitModule } from '../git/git.module';
import { InstancesModule } from '../instances/instances.module';
import { MailModule } from '../mail/mail.module';
import { StoreModule } from '../store/store.module';
import { ApprovalsController } from './approvals.controller';
import { ApprovalsService } from './approvals.service';

@Module({
  imports: [
    StoreModule,
    AgentsModule,
    forwardRef(() => MailModule),
    forwardRef(() => GitModule),
    forwardRef(() => BrowserModule),
    forwardRef(() => InstancesModule),
  ],
  controllers: [ApprovalsController],
  providers: [ApprovalsService],
  exports: [ApprovalsService],
})
export class ApprovalsModule {}