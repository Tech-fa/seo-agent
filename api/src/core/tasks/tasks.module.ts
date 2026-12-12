import { Module } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module';
import { StoreModule } from '../store/store.module';
import { TasksController } from './tasks.controller';
import { TasksService } from './tasks.service';

@Module({
  imports: [StoreModule, AgentsModule],
  controllers: [TasksController],
  providers: [TasksService],
  exports: [TasksService],
})
export class TasksModule {}