import { Controller, Get, Param, Post } from '@nestjs/common';
import { toConnectionHttpException } from './connection.errors.mapper';
import { ConnectionsService } from './connections.service';

@Controller('connections')
export class ConnectionsController {
  constructor(private readonly connections: ConnectionsService) {}

  @Get()
  list() {
    return { connections: this.connections.listConnections() };
  }

  @Post(':provider/connect')
  async connect(@Param('provider') provider: string) {
    try {
      return await this.connections.connect(provider);
    } catch (error) {
      throw toConnectionHttpException(error);
    }
  }

  @Post(':provider/reconnect')
  async reconnect(@Param('provider') provider: string) {
    try {
      return await this.connections.reconnect(provider);
    } catch (error) {
      throw toConnectionHttpException(error);
    }
  }

  @Post(':provider/disconnect')
  disconnect(@Param('provider') provider: string) {
    try {
      this.connections.disconnect(provider);
      return { ok: true };
    } catch (error) {
      throw toConnectionHttpException(error);
    }
  }
}