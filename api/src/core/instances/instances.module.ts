import { Module } from '@nestjs/common';
import { InstancesService } from './instances.service';

@Module({
  providers: [InstancesService],
  exports: [InstancesService],
})
export class InstancesModule {}
