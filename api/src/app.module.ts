import { Module } from '@nestjs/common';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ServeStaticModule } from '@nestjs/serve-static';
import { AgentSessionModule } from './core/agent-session/agent-session.module';
import { AgentsModule } from './core/agents/agents.module';
import { ApprovalsModule } from './core/approvals/approvals.module';
import { BrowserModule } from './core/browser/browser.module';
import { ChangesModule } from './core/changes/changes.module';
import { ConnectionsModule } from './core/connections/connections.module';
import { GitModule } from './core/git/git.module';
import { InstancesModule } from './core/instances/instances.module';
import { LoopModule } from './core/loop/loop.module';
import { MailModule } from './core/mail/mail.module';
import { StoreModule } from './core/store/store.module';
import { TasksModule } from './core/tasks/tasks.module';
import { ToolsModule } from './core/tools/tools.module';
import { ViewsModule } from './core/views/views.module';
import { WorkspacesModule } from './core/workspaces/workspaces.module';
import { HealthModule } from './health/health.module';
import { LoggingModule } from './logging/logging.module';

const webDist = join(__dirname, '..', '..', '..', 'web', 'dist');

@Module({
  imports: [
    LoggingModule,
    HealthModule,
    StoreModule,
    WorkspacesModule,
    AgentsModule,
    InstancesModule,
    TasksModule,
    LoopModule,
    AgentSessionModule,
    ToolsModule,
    ConnectionsModule,
    BrowserModule,
    MailModule,
    GitModule,
    ApprovalsModule,
    ChangesModule,
    ViewsModule,
    ...(existsSync(webDist)
      ? [
          ServeStaticModule.forRoot({
            rootPath: webDist,
            exclude: ['/api/(.*)'],
          }),
        ]
      : []),
  ],
})
export class AppModule {}