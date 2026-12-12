import { Injectable } from '@nestjs/common';
import type { ITasksService } from './tasks.service.interface';

@Injectable()
export class TasksService implements ITasksService {
  readonly moduleId = 'tasks' as const;
}
