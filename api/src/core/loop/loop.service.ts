import { Injectable } from '@nestjs/common';
import type { ILoopService } from './loop.service.interface';

@Injectable()
export class LoopService implements ILoopService {
  readonly moduleId = 'loop' as const;
}
