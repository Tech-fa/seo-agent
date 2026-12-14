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
import {
  CreateInstanceDto,
  PatchInstanceProfileDto,
  PatchInstanceSettingsDto,
} from './instance.dtos';
import { instanceToResponse } from './instance.mapper';
import { toInstanceHttpException } from './instance.errors';
import { InstancesService } from './instances.service';

@Controller('instances')
export class InstancesController {
  constructor(private readonly instances: InstancesService) {}

  @Get()
  list(@Query('workspaceId') workspaceId?: string) {
    return {
      instances: this.instances.list(workspaceId).map(instanceToResponse),
    };
  }

  @Get(':id')
  get(@Param('id') id: string) {
    const instance = this.instances.get(id);
    if (!instance) {
      throw new NotFoundException({
        code: 'INSTANCE_NOT_FOUND',
        message: 'Instance not found',
      });
    }
    return instanceToResponse(instance);
  }

  @Post()
  create(@Body() body: CreateInstanceDto) {
    try {
      return instanceToResponse(
        this.instances.create({
          workspaceId: body.workspaceId,
          kindId: body.kind,
          settings: body.settings,
        }),
      );
    } catch (error) {
      throw toInstanceHttpException(error);
    }
  }

  @Patch(':id')
  patchSettings(@Param('id') id: string, @Body() body: PatchInstanceSettingsDto) {
    try {
      return instanceToResponse(
        this.instances.patchSettings(id, { settings: body.settings }),
      );
    } catch (error) {
      throw toInstanceHttpException(error);
    }
  }

  @Post(':id/resume')
  resume(@Param('id') id: string) {
    try {
      return instanceToResponse(this.instances.resumeFromWait(id));
    } catch (error) {
      throw toInstanceHttpException(error);
    }
  }

  @Patch(':id/profile')
  patchProfile(
    @Param('id') id: string,
    @Body() body: PatchInstanceProfileDto,
  ) {
    try {
      return instanceToResponse(
        this.instances.patchProfile(id, { profile: body.profile }),
      );
    } catch (error) {
      throw toInstanceHttpException(error);
    }
  }
}