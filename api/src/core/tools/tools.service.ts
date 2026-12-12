import { Injectable } from '@nestjs/common';
import type { IToolsService } from './tools.service.interface';

@Injectable()
export class ToolsService implements IToolsService {
  readonly moduleId = 'tools' as const;
}
