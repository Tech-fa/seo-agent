import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CreateTaskDto, PatchTaskDto } from './task.dtos';
import { toTaskHttpException } from './task.errors';
import { TasksService } from './tasks.service';

@Controller('tasks')
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  @Get()
  list(@Query('kind') kind?: string, @Query('group') group?: string) {
    return { tasks: this.tasks.list({ kind, group }) };
  }

  @Get('kinds/:kindId/tools')
  listKindTools(@Param('kindId') kindId: string) {
    try {
      return { tools: this.tasks.listKindTools(kindId) };
    } catch (error) {
      throw toTaskHttpException(error);
    }
  }

  @Get(':id')
  get(@Param('id') id: string) {
    const task = this.tasks.get(id);
    if (!task) {
      throw new NotFoundException({
        code: 'TASK_NOT_FOUND',
        message: 'Task not found',
      });
    }
    return task;
  }

  @Post()
  create(@Body() body: CreateTaskDto) {
    try {
      return this.tasks.create({
        kind: body.kind,
        slug: body.slug,
        name: body.name,
        group: body.group,
        instructions: body.instructions,
        doneLooksLike: body.doneLooksLike,
        allowedTools: body.allowedTools,
        limits: body.limits,
        enabled: body.enabled,
      });
    } catch (error) {
      throw toTaskHttpException(error);
    }
  }

  @Patch(':id')
  patch(@Param('id') id: string, @Body() body: PatchTaskDto) {
    try {
      return this.tasks.patch(id, body);
    } catch (error) {
      throw toTaskHttpException(error);
    }
  }

  @Post(':id/duplicate')
  duplicate(@Param('id') id: string) {
    try {
      return this.tasks.duplicate(id);
    } catch (error) {
      throw toTaskHttpException(error);
    }
  }

  @Post(':id/enable')
  enable(@Param('id') id: string) {
    try {
      return this.tasks.setEnabled(id, true);
    } catch (error) {
      throw toTaskHttpException(error);
    }
  }

  @Post(':id/disable')
  disable(@Param('id') id: string) {
    try {
      return this.tasks.setEnabled(id, false);
    } catch (error) {
      throw toTaskHttpException(error);
    }
  }
}