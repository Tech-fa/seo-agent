import { Module, forwardRef } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module';
import { GitModule } from '../git/git.module';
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
  ],
  controllers: [ApprovalsController],
  providers: [ApprovalsService],
  exports: [ApprovalsService],
})
export class ApprovalsModule {}