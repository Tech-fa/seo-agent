import { Module } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module';
import { StoreModule } from '../store/store.module';
import { ViewsModule } from '../views/views.module';
import { ChangesLifecycleService } from './changes-lifecycle.service';
import { ChangesService } from './changes.service';

@Module({
  imports: [StoreModule, AgentsModule, ViewsModule],
  providers: [ChangesService, ChangesLifecycleService],
  exports: [ChangesService],
})
export class ChangesModule {}