import { Module, forwardRef } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module';
import { MailModule } from '../mail/mail.module';
import { StoreModule } from '../store/store.module';
import { ApprovalsService } from './approvals.service';

@Module({
  imports: [StoreModule, AgentsModule, forwardRef(() => MailModule)],
  providers: [ApprovalsService],
  exports: [ApprovalsService],
})
export class ApprovalsModule {}