import {
  Body,
  Controller,
  Headers,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import type { CallToolInput } from './tools.service.interface';
import {
  ToolsService,
  UnauthorizedToolTokenError,
} from './tools.service';

@Controller('tools/mcp')
export class ToolsController {
  constructor(private readonly tools: ToolsService) {}

  @Post('list')
  list(@Headers('authorization') authorization?: string) {
    const token = parseBearer(authorization);
    if (!token || !this.tools.validateToken(token)) {
      throw new UnauthorizedException({
        code: 'TOOL_TOKEN_INVALID',
        message: 'Invalid tool session token',
      });
    }
    return { tools: this.tools.listToolsForToken(token) };
  }

  @Post('call')
  async call(
    @Headers('authorization') authorization: string | undefined,
    @Body() body: CallToolInput,
  ) {
    const token = parseBearer(authorization);
    if (!token || !this.tools.validateToken(token)) {
      throw new UnauthorizedException({
        code: 'TOOL_TOKEN_INVALID',
        message: 'Invalid tool session token',
      });
    }
    try {
      return this.tools.callToolForToken(token, body);
    } catch (error) {
      if (error instanceof UnauthorizedToolTokenError) {
        throw new UnauthorizedException({
          code: 'TOOL_TOKEN_INVALID',
          message: 'Invalid tool session token',
        });
      }
      throw error;
    }
  }
}

function parseBearer(authorization?: string): string | null {
  if (!authorization?.startsWith('Bearer ')) {
    return null;
  }
  const token = authorization.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}