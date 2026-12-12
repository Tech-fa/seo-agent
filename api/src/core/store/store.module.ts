import { Module } from '@nestjs/common';
import { EventsService } from './events.service';
import { StoreService } from './store.service';

@Module({
  providers: [StoreService, EventsService],
  exports: [StoreService, EventsService],
})
export class StoreModule {}