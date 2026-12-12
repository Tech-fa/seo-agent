import { Injectable } from '@nestjs/common';
import type { IInstancesService } from './instances.service.interface';

@Injectable()
export class InstancesService implements IInstancesService {
  readonly moduleId = 'instances' as const;
}
