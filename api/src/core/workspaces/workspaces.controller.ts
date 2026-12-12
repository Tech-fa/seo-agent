import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { CreateWorkspaceDto, UpdateWorkspaceSettingsDto } from './workspace.dtos';
import { toWorkspaceHttpException } from './workspace.errors';
import { workspaceToResponse } from './workspace.mapper';
import { WorkspacesService } from './workspaces.service';

@Controller('workspaces')
export class WorkspacesController {
  constructor(private readonly workspaces: WorkspacesService) {}

  @Get()
  list() {
    return {
      workspaces: this.workspaces.list().map(workspaceToResponse),
    };
  }

  @Get(':id')
  get(@Param('id') id: string) {
    const workspace = this.workspaces.get(id);
    if (!workspace) {
      throw new NotFoundException({ code: 'WORKSPACE_NOT_FOUND', message: 'Workspace not found' });
    }
    return workspaceToResponse(workspace);
  }

  @Post()
  create(@Body() body: CreateWorkspaceDto) {
    try {
      return workspaceToResponse(this.workspaces.create(body));
    } catch (error) {
      throw toWorkspaceHttpException(error);
    }
  }

  @Patch(':id')
  updateSettings(
    @Param('id') id: string,
    @Body() body: UpdateWorkspaceSettingsDto,
  ) {
    try {
      return workspaceToResponse(this.workspaces.updateSettings(id, body));
    } catch (error) {
      throw toWorkspaceHttpException(error);
    }
  }

  @Post(':id/pause')
  pause(@Param('id') id: string) {
    try {
      return workspaceToResponse(this.workspaces.pause(id));
    } catch (error) {
      throw toWorkspaceHttpException(error);
    }
  }

  @Post(':id/resume')
  resume(@Param('id') id: string) {
    try {
      return workspaceToResponse(this.workspaces.resume(id));
    } catch (error) {
      throw toWorkspaceHttpException(error);
    }
  }

  @Post(':id/archive')
  archive(@Param('id') id: string) {
    try {
      return workspaceToResponse(this.workspaces.archive(id));
    } catch (error) {
      throw toWorkspaceHttpException(error);
    }
  }
}