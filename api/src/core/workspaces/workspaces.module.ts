import { forwardRef, Module } from '@nestjs/common';
import { InstancesModule } from '../instances/instances.module';
import { StoreModule } from '../store/store.module';
import { WorkspacesController } from './workspaces.controller';
import { WorkspacesService } from './workspaces.service';

@Module({
  imports: [StoreModule, forwardRef(() => InstancesModule)],
  controllers: [WorkspacesController],
  providers: [WorkspacesService],
  exports: [WorkspacesService],
})
export class WorkspacesModule {}