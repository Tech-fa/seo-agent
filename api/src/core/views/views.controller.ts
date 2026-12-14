import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { InstancesService } from '../instances/instances.service';
import type { ViewQuery } from './view.types';
import { ViewsService } from './views.service';

@Controller('instances')
export class ViewsController {
  constructor(
    private readonly instances: InstancesService,
    private readonly views: ViewsService,
  ) {}

  @Get(':id/views')
  listViews(@Param('id') id: string) {
    const instance = this.instances.get(id);
    if (!instance) {
      throw new NotFoundException({
        code: 'INSTANCE_NOT_FOUND',
        message: 'Instance not found',
      });
    }
    return { views: this.views.listForInstance(instance) };
  }

  @Post(':id/views/query')
  runQuery(@Param('id') id: string, @Body() body: { query: ViewQuery }) {
    const instance = this.instances.get(id);
    if (!instance) {
      throw new NotFoundException({
        code: 'INSTANCE_NOT_FOUND',
        message: 'Instance not found',
      });
    }
    return {
      rows: this.views.runQuery(instance, body.query),
    };
  }
}