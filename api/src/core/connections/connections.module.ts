import { Module } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module';
import { StoreModule } from '../store/store.module';
import { ConnectionsController } from './connections.controller';
import { ConnectionsService } from './connections.service';

@Module({
  imports: [StoreModule, AgentsModule],
  controllers: [ConnectionsController],
  providers: [ConnectionsService],
  exports: [ConnectionsService],
})
export class ConnectionsModule {}