import { Module, forwardRef } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module';
import { ApprovalsModule } from '../approvals/approvals.module';
import { BrowserModule } from '../browser/browser.module';
import { ConnectionsModule } from '../connections/connections.module';
import { InstancesModule } from '../instances/instances.module';
import { StoreModule } from '../store/store.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { ContactsService } from './contacts.service';
import { MailController } from './mail.controller';
import { MailService } from './mail.service';
import { WaitAlertsService } from './wait-alerts.service';
import { WaitMonitorService } from './wait-monitor.service';
import { WeeklySummaryService } from './weekly-summary.service';

@Module({
  imports: [
    StoreModule,
    forwardRef(() => ConnectionsModule),
    AgentsModule,
    BrowserModule,
    forwardRef(() => WorkspacesModule),
    forwardRef(() => InstancesModule),
    forwardRef(() => ApprovalsModule),
  ],
  controllers: [MailController],
  providers: [
    ContactsService,
    MailService,
    WaitAlertsService,
    WaitMonitorService,
    WeeklySummaryService,
  ],
  exports: [MailService, ContactsService, WaitAlertsService, WaitMonitorService],
})
export class MailModule {}