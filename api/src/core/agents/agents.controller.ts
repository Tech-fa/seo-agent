import {
  Body,
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { AgentsService } from './agents.service';
import {
  DataDefinedDomainError,
  DataDefinedErrorCode,
} from './data-defined.errors';
import type {
  DataDefinedExportBundle,
  DataDefinedKindWriteInput,
} from './data-defined.types';

function mapAgentError(error: unknown): never {
  if (error instanceof DataDefinedDomainError) {
    const status =
      error.code === DataDefinedErrorCode.KIND_ID_EXISTS ||
      error.code === DataDefinedErrorCode.UNKNOWN_TOOL
        ? HttpStatus.BAD_REQUEST
        : error.code === DataDefinedErrorCode.KIND_NOT_FOUND
          ? HttpStatus.NOT_FOUND
          : HttpStatus.BAD_REQUEST;
    throw new HttpException(
      {
        code: error.code,
        message: error.message,
        tool: error.detail,
      },
      status,
    );
  }
  throw error;
}

@Controller('agents')
export class AgentsController {
  constructor(
    private readonly agents: AgentsService,
    private readonly moduleRef: ModuleRef,
  ) {}

  private refreshTools(): void {
    // Lazy require avoids a static import cycle (agents → tools → instances → workspaces).
    const { ToolsService: ToolsServiceClass } =
      require('../tools/tools.service') as typeof import('../tools/tools.service');
    this.moduleRef.get(ToolsServiceClass, { strict: false }).reloadPackTools();
  }

  @Get()
  list() {
    return { kinds: this.agents.listKinds() };
  }

  @Get('shareable-tools')
  listShareableTools() {
    return { tools: this.agents.listShareableTools() };
  }

  @Post('import')
  importKind(
    @Body() body: { bundle: DataDefinedExportBundle; id?: string },
  ) {
    try {
      const kind = this.agents.importDataDefined(body.bundle, body.id);
      this.refreshTools();
      return { kind };
    } catch (error) {
      mapAgentError(error);
    }
  }

  @Post()
  createDataDefined(@Body() body: DataDefinedKindWriteInput) {
    try {
      const kind = this.agents.createDataDefined(body);
      this.refreshTools();
      return { kind };
    } catch (error) {
      mapAgentError(error);
    }
  }

  @Patch(':kindId')
  patchKind(
    @Param('kindId') kindId: string,
    @Body() body: { enabled?: boolean } & Partial<DataDefinedKindWriteInput>,
  ) {
    try {
      if (body.enabled !== undefined && Object.keys(body).length === 1) {
        const kind = this.agents.setKindEnabled(kindId, body.enabled);
        this.refreshTools();
        return { kind };
      }
      if (body.enabled !== undefined) {
        this.agents.setKindEnabled(kindId, body.enabled);
        this.refreshTools();
      }
      const {
        enabled: _enabled,
        ...rest
      } = body;
      const kind = this.agents.updateDataDefined(kindId, {
        id: kindId,
        name: rest.name ?? '',
        description: rest.description ?? '',
        rolePrompt: rest.rolePrompt ?? '',
        requires: rest.requires,
        budgets: rest.budgets,
        actionTypes: rest.actionTypes,
        settingsSchema: rest.settingsSchema,
        tasks: rest.tasks ?? [],
      });
      this.refreshTools();
      return { kind };
    } catch (error) {
      mapAgentError(error);
    }
  }

  @Get(':kindId/export')
  exportKind(@Param('kindId') kindId: string): DataDefinedExportBundle {
    try {
      return this.agents.exportDataDefined(kindId);
    } catch (error) {
      mapAgentError(error);
    }
  }

}