import { Injectable } from '@nestjs/common';
import type { IChangesService } from './changes.service.interface';

@Injectable()
export class ChangesService implements IChangesService {
  readonly moduleId = 'changes' as const;
}
