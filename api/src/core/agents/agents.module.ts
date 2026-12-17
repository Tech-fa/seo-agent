import { Module, forwardRef } from '@nestjs/common';
import { ConnectionsModule } from '../connections/connections.module';
import { InstancesModule } from '../instances/instances.module';
import { StoreModule } from '../store/store.module';
import { AgentsController } from './agents.controller';
import { AgentsService } from './agents.service';
import { PackJobsService } from './pack-jobs.service';

@Module({
  imports: [
    StoreModule,
    forwardRef(() => ConnectionsModule),
    forwardRef(() => InstancesModule),
  ],
  controllers: [AgentsController],
  providers: [AgentsService, PackJobsService],
  exports: [AgentsService, PackJobsService],
})
export class AgentsModule {}